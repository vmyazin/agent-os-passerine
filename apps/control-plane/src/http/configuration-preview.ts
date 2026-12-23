import { createHmac } from 'node:crypto';
import { MAX_AGENT_OS_CONFIG_SOURCE_BYTES } from '@agentos/core';
import { z } from 'zod';
import { authConfigFromEnv } from '../auth/auth';
import type { previewTargetSchema } from './contracts';

export const previewInputSchema = z
  .object({
    projectId: z.string().min(1).max(128).nullable(),
    yaml: z
      .string()
      .min(1)
      .refine(
        (value) => Buffer.byteLength(value) <= MAX_AGENT_OS_CONFIG_SOURCE_BYTES,
        'configuration source is too large',
      ),
  })
  .strict();

// A stateless receipt binds the exact submission and intended project to the
// revision read by Plan. Only a preview with a real change receives a receipt.
export function signPreview(
  input: z.infer<typeof previewInputSchema>,
  target: z.infer<typeof previewTargetSchema>,
) {
  return createHmac('sha256', authConfigFromEnv(process.env).sessionSecret)
    .update(
      JSON.stringify([
        'configuration-preview-v1',
        input.projectId,
        input.yaml,
        target.projectId,
        target.fromRevision,
        target.fromDigest,
        target.repositorySha,
      ]),
    )
    .digest('hex');
}
