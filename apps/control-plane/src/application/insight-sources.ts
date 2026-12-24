import { createHash } from 'node:crypto';
import {
  alphaCurrentKey,
  alphaRecordSchema,
  alphaRevisionKey,
  asObject,
  insightsForRun,
  insightsKey,
  projectInsightsSchema,
  type AlphaRecord,
  type DomainRepository,
  type InsightSource,
  type JsonValue,
  type ProjectId,
  type RunInsights,
  type WorkflowRun,
} from '@agentos/core';

export type InsightEvidence = InsightSource & { readonly text: string };

export const contentDigest = (value: string) =>
  createHash('sha256').update(value).digest('hex').slice(0, 16);

async function alphaDocument(
  repo: DomainRepository,
  id: ProjectId,
  key: string,
) {
  const parsed = alphaRecordSchema.safeParse(
    (await repo.getProjectDocument(id, key))?.data,
  ).data;
  return parsed?.projectId === id ? parsed : undefined;
}

// Drafts and unapproved proposals are not decisions yet. While a scope change
// is being drafted, the plan it would replace is still the accepted one.
export async function approvedPlan(repo: DomainRepository, id: ProjectId) {
  let record = await alphaDocument(repo, id, alphaCurrentKey);
  if (record && !record.approvedId && record.replaces)
    record = await alphaDocument(repo, id, alphaRevisionKey(record.replaces));
  return record?.approvedId
    ? alphaDocument(repo, id, alphaRevisionKey(record.approvedId))
    : undefined;
}

export function planEvidence(record?: AlphaRecord): InsightEvidence[] {
  if (!record?.plan) return [];
  const { plan } = record;
  const text = [
    'Approved plan: ' + plan.summary,
    ...(record.reason ? ['Reason for the change: ' + record.reason] : []),
    ...plan.exclusions.map((x) => 'Out of scope: ' + x),
    ...plan.assumptions.map((x) => 'Assumption: ' + x),
    ...plan.journeys.map((x) => 'Outcome: ' + x.outcome),
  ].join('\n');
  return [
    {
      id: 'plan:' + record.id,
      type: 'plan',
      label: plan.summary.slice(0, 200),
      ref: record.id,
      digest: contentDigest(text),
      text,
    },
    // The question identifies a decision across plan revisions. A new digest
    // for the same question means the owner changed their answer.
    ...record.answers.map(({ question, answer }): InsightEvidence => ({
      id: 'answer:' + contentDigest(question),
      type: 'decision',
      label: question.slice(0, 200),
      ref: record.id,
      digest: contentDigest(answer),
      text: 'Question: ' + question + '\nOwner decision: ' + answer,
    })),
  ];
}

export const decisionDigests = (record?: AlphaRecord) =>
  new Map(
    planEvidence(record)
      .filter((source) => source.type === 'decision')
      .map((source) => [source.id, source.digest]),
  );

export const runSourceId = (run: WorkflowRun) => 'run:' + run.id;

function plainText(value: JsonValue | undefined): string {
  if (typeof value === 'string') return value;
  const body = asObject(value);
  for (const key of ['question', 'text', 'answer', 'message', 'reply'])
    if (typeof body?.[key] === 'string') return body[key];
  return '';
}

/** Only what the owner asked for and approved. Never logs, diffs or errors. */
export async function runEvidence(
  repo: DomainRepository,
  run: WorkflowRun,
  approvedRequirements: (runId: string) => Promise<readonly string[]>,
): Promise<InsightEvidence> {
  const input = asObject(run.input);
  const title =
    typeof input?.title === 'string' && input.title.trim()
      ? input.title.trim()
      : 'Completed run';
  const [requirements, messages] = await Promise.all([
    // A delegated task repeats the approved plan, which is its own source.
    input?.delegation ? [] : approvedRequirements(run.id),
    repo.listInboxMessages(run.id, 'replied', { limit: 20 }),
  ]);
  const text = [
    'Completed: ' + title,
    ...(typeof input?.description === 'string' ? [input.description] : []),
    ...requirements.map((x) => 'Approved requirement: ' + x),
    ...messages.flatMap(({ body, reply }) => {
      const answer = plainText(reply);
      return answer
        ? ['Question: ' + plainText(body), 'Owner decision: ' + answer]
        : [];
    }),
  ].join('\n');
  return {
    id: runSourceId(run),
    type: 'run',
    label: title.slice(0, 200),
    ref: run.id,
    digest: contentDigest(text),
    text,
  };
}

/** Unreadable insights must never stop a run or a plan from starting. */
export async function acceptedInsights(
  repo: DomainRepository,
  id: ProjectId,
): Promise<RunInsights> {
  const state = projectInsightsSchema.safeParse(
    (await repo.getProjectDocument(id, insightsKey))?.data,
  ).data;
  if (!state?.items.some((item) => item.status === 'active')) return [];
  return insightsForRun(state, decisionDigests(await approvedPlan(repo, id)));
}
