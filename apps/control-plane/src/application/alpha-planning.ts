import { randomUUID } from 'node:crypto';
import { planAlpha } from '@agentos/adapters';
import {
  parseAlphaPlan,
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
        status: 'planning',
        calls: current.calls + 1,
        message: null,
      };
    },
  );
  if (!changed || !loaded) return record;
  const { source, prior, html } = loaded;
  let update: Partial<AlphaRecord>;
  try {
    const { result, usage } = await planner(
      process.env.AGENTOS_CODEX_BIN?.trim() ?? '',
      {
        brief: record.brief,
        answers: record.answers,
        memory: source.memory,
        html,
        command: source.command,
        available: source.available,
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
              plan: parseAlphaPlan(result.plan, source.available),
              usage,
              expiresAt: new Date(Date.now() + 86400000).toISOString(),
              totalMicrodollars: Math.min(
                source.dailyMicrodollars,
                result.plan.tasks.length * source.perTaskMicrodollars,
              ),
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
        : 'No valid proposal returned. Check Codex sign-in, quota and scope. A retry uses another subscription call.',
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
