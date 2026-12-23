import { z } from 'zod';
export const alphaCheckSchema = z.strictObject({
  id: z.string(),
  expected: z.string(),
  observed: z.string(),
  kind: z.enum(['automatic', 'manual']),
  passed: z.boolean().nullable(),
});
export const alphaEvidenceSchema = z.strictObject({
  id: z.uuid(),
  previous: z.uuid().nullable(),
  proposalId: z.uuid(),
  sha: z.string().regex(/^[0-9a-f]{40}$/),
  runId: z.string(),
  baseline: z.string(),
  checks: z.array(alphaCheckSchema),
  recordedAt: z.iso.datetime(),
  operator: z.string().nullable(),
});
export type AlphaEvidence = z.infer<typeof alphaEvidenceSchema>;
export const evidenceKey = (proposal: string, sha: string, id: string) =>
  'alpha:evidence:' + proposal + ':' + sha + ':' + id;
export function alphaOutcome(
  evidence: Pick<AlphaEvidence, 'proposalId' | 'sha' | 'baseline' | 'checks'>,
  proposalId: string,
  sha: string,
  required: string[],
) {
  if (
    !required.length ||
    evidence.proposalId !== proposalId ||
    evidence.sha !== sha ||
    evidence.baseline !== 'passed' ||
    evidence.checks.length !== required.length
  )
    return 'failed';
  let pending = false;
  for (const id of required) {
    const check = evidence.checks.find((c) => c.id === id);
    if (!check || check.passed === false) return 'failed';
    if (check.passed === null) {
      if (check.kind !== 'manual') return 'failed';
      pending = true;
    }
  }
  return pending ? 'manual' : 'ready';
}
