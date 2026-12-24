import { subscriptionEnvironment } from './local-subscriptions';
import { randomUUID } from 'node:crypto';
import { planAlpha, planningFailure } from '@agentos/adapters';
import {
  alphaRequestExpired,
  parseAlphaPlan,
  findSelectableModel,
  isSubscriptionModel,
  type AlphaRecord,
  type DomainRepository,
  type ProjectId,
} from '@agentos/core';
import {
  alphaChange,
  alphaConflict,
  awaitingBrief,
  editedOrigin,
  emptyAlpha,
  type AlphaDraft,
} from './alpha-plans';
import type { alphaContext } from './alpha-source';
import { acceptedInsights } from './insight-sources';

type Request = { revision: number; key: string };
export type PlanningTurn = {
  kind: 'brief' | 'answer' | 'revision';
  text: string;
  decision?: number | undefined;
};

// Save the new turn in the same optimistic write that reserves the call.
// Replays and concurrent tabs cannot append another answer or start a second call.
function nextDraft(
  current: AlphaRecord | null,
  turn?: PlanningTurn,
): AlphaDraft {
  if (turn?.kind === 'brief' && awaitingBrief(current))
    return {
      ...emptyAlpha(turn.text),
      calls: current?.status === 'drafting' ? current.calls : 0,
    };
  if (!current) alphaConflict('Start with a project brief.');
  if (turn?.kind === 'answer') return answered(current, turn.text);
  if (turn?.kind === 'revision') {
    if (current.status !== 'proposal' || !current.plan)
      alphaConflict('Review the latest proposal before revising.');
    const answers = [...current.answers];
    if (turn.decision === undefined)
      answers.push({
        question: 'What should change in the proposal?',
        answer: turn.text,
      });
    else {
      const prior = answers[turn.decision];
      if (!prior)
        alphaConflict('That decision changed. Review the latest proposal.');
      answers[turn.decision] = { ...prior, answer: turn.text };
    }
    return {
      ...current,
      proposalId: null,
      expiresAt: null,
      totalMicrodollars: null,
      answers,
    };
  }
  if (current.status === 'draft')
    return turn
      ? {
          ...current,
          brief: turn.text,
          briefOrigin: editedOrigin(current, turn.text),
        }
      : current;
  if (
    !turn &&
    current.status === 'planning' &&
    alphaRequestExpired(current.updatedAt)
  )
    return current;
  alphaConflict(
    'The conversation changed or a request is already running. Refresh to see the latest message.',
  );
}

function answered(current: AlphaRecord | null, answer: string): AlphaDraft {
  if (current?.status !== 'question' || !current.question)
    alphaConflict('This question is no longer open.');
  return {
    ...current,
    status: 'draft',
    question: null,
    answers: [
      ...current.answers,
      { question: current.question.question, answer },
    ],
  };
}
export async function generateAlpha(
  repo: DomainRepository,
  id: ProjectId,
  input: Request & { turn?: PlanningTurn | undefined },
  context: (current: AlphaDraft) => ReturnType<typeof alphaContext>,
  planner = planAlpha,
) {
  let loaded: Awaited<ReturnType<typeof alphaContext>> | undefined;
  const { record, changed } = await alphaChange(
    repo,
    id,
    'generate',
    input,
    async (current) => {
      const draft = nextDraft(current, input.turn);
      loaded = await context(draft);
      return {
        ...draft,
        source: loaded.source,
        plannerModelId: loaded.source ? loaded.source.modelId : loaded.modelId,
        usage: null,
        status: 'planning',
        calls: draft.calls + 1,
        message: null,
      };
    },
  );
  if (!changed || !loaded) return record;
  const { source, prior } = loaded;
  const modelId = loaded.source ? loaded.source.modelId : loaded.modelId;
  const name =
    findSelectableModel(modelId)?.label.split(' · ')[0] ?? 'The agent';
  const available = source?.available ?? 3;
  // Kept apart from source.memory, which approval compares byte for byte.
  // Accepting an insight must not invalidate a proposal under review.
  const insights = await acceptedInsights(repo, id);
  let update: Partial<AlphaRecord>;
  try {
    const { result, usage } = await planner(
      {
        modelId,
        environment: subscriptionEnvironment(process.env),
        repository: repo,
      },
      {
        brief: record.brief,
        answers: record.answers,
        ...(record.plan ? { previousProposal: record.plan } : {}),
        ...(loaded.source
          ? {
              memory: loaded.source.memory,
              html: loaded.html,
              command: loaded.source.command,
            }
          : { memory: loaded.memory }),
        ...(insights.length ? { insights } : {}),
        available,
        prior,
        reason: record.reason,
      },
      AbortSignal.timeout(125000),
    );
    update =
      result.kind === 'blocked'
        ? { status: 'draft', message: result.reason, usage }
        : result.kind === 'question'
          ? { status: 'question', question: result.question, usage }
          : {
              status: 'proposal',
              plan: parseAlphaPlan(result.plan, available),
              usage,
              expiresAt: source
                ? new Date(Date.now() + 86400000).toISOString()
                : null,
              totalMicrodollars: source ? 0 : null,
            };
  } catch (error) {
    const retry = isSubscriptionModel(modelId)
      ? 'Retrying uses another subscription request.'
      : 'Retrying may incur another charge.';
    update = {
      status: 'draft',
      message: planningFailure(error, name) + ' ' + retry,
    };
  }
  return (
    await alphaChange(
      repo,
      id,
      'result',
      { revision: record.revision, key: randomUUID() },
      (_, next) => ({
        ...record,
        ...update,
        proposalId: update.status === 'proposal' ? next : null,
      }),
    )
  ).record;
}

export async function answerAlpha(
  repo: DomainRepository,
  id: ProjectId,
  input: Request & { answer: string },
) {
  return (
    await alphaChange(repo, id, 'answer', input, (current) =>
      answered(current, input.answer),
    )
  ).record;
}

// Preparing a brief never calls the planner, changes the plan or grants work.
// Only the server's checked-out source can become the basis for approval.
export async function prepareAlpha(
  repo: DomainRepository,
  id: ProjectId,
  input: Request & { proposalId: string; modelId: string },
  context: (current: AlphaRecord) => ReturnType<typeof alphaContext>,
) {
  return alphaChange(repo, id, 'prepare', input, async (current, nextId) => {
    if (
      current?.status !== 'proposal' ||
      !current.plan ||
      current.id !== input.proposalId ||
      current.proposalId !== current.id ||
      current.approvedId ||
      current.backlogId
    )
      alphaConflict('Review the latest proposal before preparing it.');
    const { source } = await context(current);
    if (
      !source ||
      source.modelId !== input.modelId ||
      !isSubscriptionModel(source.modelId)
    )
      alphaConflict(
        'Select a connected subscription and check the local project again.',
      );
    if (current.plan.tasks.length > source.available)
      alphaConflict(
        'This plan needs more tasks than this branch allows. Revise the plan or merge the previous delivery first.',
      );
    return {
      ...current,
      plan: parseAlphaPlan(current.plan, source.available),
      source,
      proposalId: nextId,
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
      totalMicrodollars: 0,
    };
  });
}
