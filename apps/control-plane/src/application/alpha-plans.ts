import { randomUUID, createHash } from 'node:crypto';
import {
  alphaRequestExpired,
  alphaCurrentKey,
  alphaRevisionKey,
  alphaRecordSchema,
  canonicalJsonValue,
  persistenceId,
  type AlphaRecord,
  type DomainRepository,
  type JsonValue,
  type ProjectId,
} from '@agentos/core';
import { ServiceError } from './control-plane-service';

export function alphaConflict(message: string): never {
  throw new ServiceError('alpha_conflict', message, 409);
}

export async function alphaRevision(
  repo: DomainRepository,
  id: ProjectId,
  key: string,
) {
  const doc = await repo.getProjectDocument(id, alphaRevisionKey(key));
  const parsed = alphaRecordSchema.safeParse(doc?.data);
  if (
    !parsed.success ||
    parsed.data.projectId !== id ||
    parsed.data.id !== key ||
    doc?.revision !== 1
  )
    alphaConflict(
      'Alpha history is unavailable. Refresh and review this project.',
    );
  return parsed.data;
}

export async function readAlpha(repo: DomainRepository, id: ProjectId) {
  const doc = await repo.getProjectDocument(id, alphaCurrentKey);
  if (!doc) return null;
  const parsed = alphaRecordSchema.safeParse(doc.data);
  if (
    !parsed.success ||
    parsed.data.projectId !== id ||
    parsed.data.revision !== doc.revision
  )
    alphaConflict('Unable to read this alpha revision.');
  return parsed.data;
}

type Change = { revision: number; key: string };
export type AlphaDraft = Omit<
  AlphaRecord,
  'revision' | 'id' | 'previousId' | 'updatedAt' | 'projectId'
>;

// Each action gets a write-once receipt. A lost response can be replayed,
// but the same key must never authorize a different payload or revision.
export async function alphaChange<T extends Change>(
  repo: DomainRepository,
  id: ProjectId,
  action: string,
  input: T,
  change: (
    previous: AlphaRecord | null,
    nextId: string,
  ) => AlphaDraft | Promise<AlphaDraft>,
) {
  if (!(await repo.getProject(id)))
    throw new ServiceError('not_found', 'Project not found.', 404);
  const fingerprint = createHash('sha256')
    .update(
      canonicalJsonValue({ action, input: input as unknown as JsonValue }),
    )
    .digest('hex');
  const key = 'alpha:request:' + input.key;
  const nextId = randomUUID();
  const receipt = { fingerprint, nextId };
  const first = await repo.saveProjectDocument(id, key, 0, receipt);
  const existing = first
    ? receipt
    : (await repo.getProjectDocument(id, key))?.data;
  if (
    !existing ||
    typeof existing !== 'object' ||
    !('nextId' in existing) ||
    typeof existing.nextId !== 'string' ||
    existing.fingerprint !== fingerprint
  )
    alphaConflict('This action key has already been used.');
  const current = await readAlpha(repo, id);
  if ((current?.revision ?? 0) !== input.revision) {
    if (!first) {
      let cursor = current;
      while (cursor && cursor.revision > input.revision) {
        if (cursor.id === existing.nextId)
          return { record: cursor, changed: false };
        cursor = cursor.previousId
          ? await alphaRevision(repo, id, cursor.previousId)
          : null;
      }
    }
    alphaConflict(
      'The alpha has changed. Refresh to review revision ' +
        String(current?.revision ?? 0) +
        '.',
    );
  }
  const value = await change(current, existing.nextId);
  const record = alphaRecordSchema.parse({
    ...value,
    id: existing.nextId,
    projectId: id,
    revision: input.revision + 1,
    previousId: current?.id ?? null,
    updatedAt: new Date().toISOString(),
  });
  const created = await repo.saveProjectDocument(
    id,
    alphaRevisionKey(record.id),
    0,
    record,
  );
  const immutable = created ? record : await alphaRevision(repo, id, record.id);
  // A process may have stopped between the history write and the pointer
  // update. A replay must never plan against inputs from another snapshot.
  if (
    !created &&
    canonicalJsonValue({ ...record, updatedAt: immutable.updatedAt }) !==
      canonicalJsonValue(immutable)
  )
    alphaConflict(
      'The saved action has different inputs. Refresh and review the current plan.',
    );
  if (
    !(await repo.saveProjectDocument(
      id,
      alphaCurrentKey,
      input.revision,
      immutable,
    ))
  ) {
    const winner = await readAlpha(repo, id);
    if (winner?.id === immutable.id) return { record: winner, changed: false };
    alphaConflict(
      'Another action won. Refresh to review revision ' +
        String(winner?.revision ?? 0) +
        '.',
    );
  }
  return { record: immutable, changed: true };
}

export function emptyAlpha(brief: string): AlphaDraft {
  return {
    status: 'draft',
    discovery: null,
    briefOrigin: null,
    brief,
    answers: [],
    question: null,
    plan: null,
    source: null,
    plannerModelId: null,
    proposalId: null,
    approvedId: null,
    backlogId: null,
    replaces: null,
    reason: null,
    message: null,
    expiresAt: null,
    totalMicrodollars: null,
    calls: 0,
    usage: null,
    evidenceId: null,
    finalSha: null,
    finalRunId: null,
  };
}

// An unanswered request still owns the project. Once it fails or its process
// is gone, the owner can write a brief or explicitly send another request.
export function awaitingBrief(record: AlphaRecord | null) {
  return (
    !record ||
    record.status === 'discarded' ||
    (record.status === 'drafting' &&
      (record.message !== null || alphaRequestExpired(record.updatedAt)))
  );
}

// Edits change the text, not where the first draft came from.
export function editedOrigin(
  { brief, briefOrigin }: Pick<AlphaRecord, 'brief' | 'briefOrigin'>,
  next: string,
) {
  return (
    briefOrigin && {
      ...briefOrigin,
      edited: briefOrigin.edited || next !== brief,
    }
  );
}

export async function saveBrief(
  repo: DomainRepository,
  id: ProjectId,
  input: Change & { brief: string },
) {
  return (
    await alphaChange(repo, id, 'save', input, (current) => {
      if (
        current &&
        !['drafting', 'draft', 'question', 'proposal', 'discarded'].includes(
          current.status,
        )
      )
        alphaConflict(
          'Pause and request a scope change before editing active work.',
        );
      const draft = emptyAlpha(input.brief.trim());
      // The owner's own brief wins over a repository draft still in progress.
      if (current?.status === 'drafting')
        return { ...draft, calls: current.calls };
      return current && current.status !== 'discarded'
        ? {
            ...draft,
            briefOrigin: editedOrigin(current, draft.brief),
            replaces: current.replaces,
            reason: current.reason,
            calls: current.calls,
            plannerModelId: current.plannerModelId,
            answers: current.answers,
          }
        : draft;
    })
  ).record;
}
export function alphaProject(id: string) {
  return persistenceId('project', id);
}
