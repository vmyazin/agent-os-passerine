import {
  freshAlpha,
  reopenAlpha,
  reviseAlpha,
  declineAlpha,
} from '../../../src/application/alpha-revisions';
import { reviewAlpha } from '../../../src/application/alpha-verification';
import {
  approveAlpha,
  pauseAlpha,
} from '../../../src/application/alpha-activation';
import { z } from 'zod';
import {
  alphaBriefSchema,
  alphaRecordSchema,
  parseAlphaPlan,
  persistenceId,
} from '@agentos/core';
import { handleApi } from '../../../src/http/api';
import { requireSessionAuthentication } from '../../../src/http/authenticated';
import { repositoryFromEnv } from '../../../src/persistence/repository-factory';
import { extractRepositoryBrief } from '../../../src/application/repository-brief';
import {
  controlPlaneService,
  readBriefSource,
} from '../../../src/application/runtime';
import {
  alphaChange,
  alphaConflict,
  awaitingBrief,
  emptyAlpha,
  saveBrief,
} from '../../../src/application/alpha-plans';
import {
  answerAlpha,
  generateAlpha,
  prepareAlpha,
} from '../../../src/application/alpha-planning';
import { alphaContext } from '../../../src/application/alpha-source';

const base = {
  projectId: z.string().min(1).max(200),
  key: z.uuid(),
  revision: z.number().int().nonnegative(),
};
const body = z.discriminatedUnion('action', [
  z.strictObject({
    ...base,
    action: z.literal('revise'),
    reason: z.string().trim().min(1).max(1000),
  }),
  z.strictObject({
    ...base,
    action: z.literal('reopen'),
    runId: z.string().min(1).max(200),
  }),
  z.strictObject({ ...base, action: z.literal('decline') }),
  z.strictObject({
    ...base,
    action: z.literal('accept'),
    sha: z.string().length(40),
  }),
  z.strictObject({ ...base, action: z.literal('recheck') }),
  z.strictObject({
    ...base,
    action: z.literal('observe'),
    sha: z.string().length(40),
    journeyId: z.string().max(64),
    passed: z.boolean(),
    observed: z.string().trim().min(1).max(1000),
  }),
  z.strictObject({
    ...base,
    action: z.literal('fresh'),
    brief: z.string().trim().min(1).max(4000),
  }),
  z.strictObject({
    ...base,
    action: z.literal('extract'),
    branch: z.string().min(1).max(255),
    expectedSha: z
      .string()
      .regex(/^[a-f0-9]{40}$/)
      .optional(),
    modelId: z.string().min(1).max(255),
    billing: z.enum(['subscription', 'metered']),
  }),
  z.strictObject({
    ...base,
    action: z.literal('save'),
    brief: z.string().trim().min(1).max(4000),
  }),
  z.strictObject({
    ...base,
    action: z.literal('generate'),
    turn: z
      .discriminatedUnion('kind', [
        z.strictObject({
          kind: z.literal('brief'),
          text: z.string().trim().min(1).max(4000),
        }),
        z.strictObject({
          kind: z.literal('answer'),
          text: z.string().trim().min(1).max(1000),
        }),
        z.strictObject({
          kind: z.literal('revision'),
          decision: z.number().int().nonnegative().optional(),
          text: z.string().trim().min(1).max(1000),
        }),
      ])
      .optional(),
    // The named button authorizes this exact agent, billing method and context.
    modelId: z.string().min(1).max(255),
    billing: z.enum(['subscription', 'metered']),
    mode: z.enum(['brief', 'project']),
    memoryRevision: z.number().int().nonnegative(),
  }),
  z.strictObject({
    ...base,
    action: z.literal('answer'),
    answer: z.string().trim().min(1).max(1000),
  }),
  z.strictObject({
    ...base,
    action: z.literal('prepare'),
    proposalId: z.uuid(),
    modelId: z.string().min(1).max(255),
    billing: z.literal('subscription'),
    mode: z.literal('project'),
    memoryRevision: z.number().int().nonnegative(),
  }),
  z.strictObject({
    ...base,
    action: z.literal('restore'),
    proposal: z.strictObject({
      format: z.literal('passerine-plan-v1'),
      brief: alphaBriefSchema,
      answers: alphaRecordSchema.shape.answers,
      plan: alphaRecordSchema.shape.plan.unwrap().refine((plan) => {
        try {
          parseAlphaPlan(plan, 3);
          return true;
        } catch {
          return false;
        }
      }),
    }),
  }),
  z.strictObject({
    ...base,
    action: z.literal('approve'),
    proposalId: z.uuid(),
  }),
  z.strictObject({ ...base, action: z.literal('pause') }),
  z.strictObject({ ...base, action: z.literal('discard') }),
]);

export function POST(request: Request) {
  return handleApi(
    request,
    {
      authorize: () => requireSessionAuthentication(request),
      body,
      // A complete exported plan can exceed the usual 64 KiB request limit.
      maxBodyBytes: 1024 * 1024 + 2048,
    },
    async (input) => {
      const repo = repositoryFromEnv(),
        id = persistenceId('project', input.projectId);
      const service = controlPlaneService();
      switch (input.action) {
        case 'reopen':
          await reopenAlpha(repo, id, input);
          break;
        case 'revise':
          await reviseAlpha(repo, id, input);
          break;
        case 'decline':
          await declineAlpha(repo, id, input);
          break;
        case 'observe':
        case 'accept':
        case 'recheck':
          await reviewAlpha(
            repo,
            id,
            input,
            requireSessionAuthentication(request).login,
          );
          break;
        case 'restore':
          await alphaChange(repo, id, 'restore', input, (current, nextId) => {
            if (current && current.status !== 'discarded')
              alphaConflict(
                'Restore into an empty project to keep your current work.',
              );
            const { brief, answers, plan } = input.proposal;
            // An imported plan has no trusted provenance, access or execution state.
            return {
              ...emptyAlpha(brief),
              answers,
              plan,
              status: 'proposal',
              proposalId: nextId,
            };
          });
          break;
        case 'prepare':
          await prepareAlpha(repo, id, input, (current) =>
            alphaContext(repo, service, id, current, input),
          );
          break;
        case 'approve': {
          const queue = await approveAlpha(repo, service, id, input);
          if (queue) {
            try {
              await service.advanceBacklogs(id, queue);
            } catch {
              // The approval is already durable. A later sweep can safely
              // reclaim an interrupted dispatch with the same task key.
              console.warn(
                'Initial alpha dispatch interrupted. Recovery will retry.',
              );
            }
          }
          break;
        }
        case 'pause':
          await pauseAlpha(repo, id, input);
          break;
        case 'fresh':
          await freshAlpha(repo, id, input);
          break;
        case 'extract':
          await extractRepositoryBrief(
            repo,
            id,
            input,
            await service.getRunModelSettings(),
            readBriefSource,
          );
          break;
        case 'save':
          await saveBrief(repo, id, input);
          break;
        case 'generate':
          await generateAlpha(repo, id, input, (current) =>
            alphaContext(repo, service, id, current, input),
          );
          break;
        case 'answer':
          await answerAlpha(repo, id, input);
          break;
        case 'discard':
          await alphaChange(repo, id, input.action, input, (current) => {
            if (
              !current ||
              current.replaces ||
              !(
                ['draft', 'proposal', 'question'].includes(current.status) ||
                (current.status === 'drafting' && awaitingBrief(current))
              )
            )
              alphaConflict('This draft cannot be discarded.');
            return { ...current, status: 'discarded' };
          });
          break;
      }
      return { saved: true };
    },
  );
}
