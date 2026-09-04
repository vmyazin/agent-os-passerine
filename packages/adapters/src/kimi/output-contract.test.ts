import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { specificationOutputSchema } from '../trigger/schemas.js';
import { checkOutputContract } from './output-contract.js';

const schema = z.toJSONSchema(specificationOutputSchema);

const reference = {
  projectId: 'project-1',
  runId: 'run-1',
  stepId: 'specification',
  artifactId: 'specification',
  version: 1,
  digest: 'a'.repeat(64),
  key: 'artifacts/v1/project-1/run-1/specification/specification/1',
  mediaType: 'application/json',
  sizeBytes: 128,
  retentionClass: 'working',
  createdAt: '2026-09-03T15:23:45.000Z',
  expiresAt: '2026-09-10T15:23:45.000Z',
};

const valid = {
  version: 'specification-output-v1',
  specification: reference,
  definitionOfDone: { ...reference, artifactId: 'dod' },
};

describe('checkOutputContract', () => {
  it('accepts what the workflow schema accepts', () => {
    // The two must agree on the good case, or the session refuses a
    // submission the workflow would have taken.
    expect(specificationOutputSchema.safeParse(valid).success).toBe(true);
    expect(checkOutputContract(valid, schema)).toEqual([]);
  });

  it('names the missing fields of an empty artifact reference', () => {
    // The shape a real run submitted: the envelope was there, the references
    // inside it were not, and the run died after both artifacts were written.
    const issues = checkOutputContract({ ...valid, specification: {} }, schema);
    expect(issues.join('\n')).toMatch(/specification\.projectId: missing/);
    expect(issues.join('\n')).toMatch(/specification\.digest: missing/);
    expect(issues.join('\n')).toMatch(/specification\.mediaType: missing/);
  });

  it('reports wrong types, bad literals, and extra keys by path', () => {
    expect(
      checkOutputContract({ ...valid, version: 'plan-output-v1' }, schema),
    ).toEqual([
      'version: must be "specification-output-v1", got "plan-output-v1"',
    ]);
    expect(
      checkOutputContract(
        { ...valid, specification: { ...reference, version: 'one' } },
        schema,
      ),
    ).toEqual(['specification.version: expected integer, got a string']);
    expect(
      checkOutputContract(
        { ...valid, specification: { ...reference, notes: 'extra' } },
        schema,
      ),
    ).toEqual(['specification.notes: not part of the contract']);
    expect(
      checkOutputContract(
        { ...valid, specification: { ...reference, digest: 'SHORT' } },
        schema,
      ),
    ).toEqual([`specification.digest: does not match ${'^[0-9a-f]{64}$'}`]);
    expect(
      checkOutputContract(
        {
          ...valid,
          specification: { ...reference, retentionClass: 'permanent' },
        },
        schema,
      ),
    ).toEqual([
      'specification.retentionClass: must be one of "source-bundle", ' +
        '"cloud-session-upload", "working"',
    ]);
  });

  it('says nothing when there is no schema to check against', () => {
    expect(checkOutputContract({ anything: true }, undefined)).toEqual([]);
    expect(checkOutputContract({ anything: true }, 'not a schema')).toEqual([]);
  });

  it('ignores keywords it does not implement rather than guessing', () => {
    // Rejecting something the workflow would accept is the one failure mode
    // this check must not have, so an unknown keyword passes untouched.
    expect(
      checkOutputContract(
        { when: '2026-09-03T15:23:45.000Z' },
        {
          type: 'object',
          properties: { when: { type: 'string', format: 'date-time' } },
          required: ['when'],
        },
      ),
    ).toEqual([]);
    expect(
      checkOutputContract(
        { choice: 2 },
        {
          type: 'object',
          properties: { choice: { anyOf: [{ type: 'string' }] } },
        },
      ),
    ).toEqual([]);
  });
});
