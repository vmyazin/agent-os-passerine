import { subscriptionEnvironment } from './local-subscriptions';
import { randomUUID } from 'node:crypto';
import { planAlpha } from '@agentos/adapters';
import {
  parseAlphaPlan,
  findSelectableModel,
  isSubscriptionModel,
  type AlphaRecord,
  type DomainRepository,
  type ProjectId,
} from '@agentos/core';
import { alphaChange, alphaConflict } from './alpha-plans';
import type { alphaContext } from './alpha-source';

type Request = { revision: number; key: string };
export async function generateAlpha(
  repo: DomainRepository,
  id: ProjectId,
  input: Request,
  context: (current: AlphaRecord) => ReturnType<typeof alphaContext>,
  planner = planAlpha,
) {
  let loaded: Awaited<ReturnType<typeof alphaContext>> | undefined;
  const { record, changed } = await alphaChange(
    repo,
    id,
    'generate',
    input,
    async (current) => {
      if (
        !current ||
        !(
          current.status === 'draft' ||
          (current.status === 'planning' &&
            Date.now() - Date.parse(current.updatedAt) > 150000)
        )
      )
        alphaConflict(
          'Save a draft first. A pending request cannot be repeated.',
        );
      loaded = await context(current);
      return {
        ...current,
        source: loaded.source,
        plannerModelId: loaded.source ? loaded.source.modelId : loaded.modelId,
        usage: null,
        status: 'planning',
        calls: current.calls + 1,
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
        ...(loaded.source
          ? {
              memory: loaded.source.memory,
              html: loaded.html,
              command: loaded.source.command,
            }
          : { memory: loaded.memory }),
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
    const oversized =
      error instanceof Error &&
      error.message.startsWith(
        'This plan exceeds the remaining delivery depth.',
      );
    update = {
      status: 'draft',
      message: oversized
        ? 'The proposal exceeds the remaining delivery depth. Narrow the brief or merge previous work.'
        : isSubscriptionModel(modelId)
          ? `No valid proposal returned. Check ${name} sign-in, quota and scope. A retry uses another subscription call.`
          : `${name} did not return a valid proposal. Check the API key and usage limits. Retrying may incur another charge.`,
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
    await alphaChange(repo, id, 'answer', input, (current) => {
      if (current?.status !== 'question' || !current.question)
        alphaConflict('This question is no longer open.');
      return {
        ...current,
        status: 'draft',
        question: null,
        answers: [
          ...current.answers,
          { question: current.question.question, answer: input.answer },
        ],
      };
    })
  ).record;
}
