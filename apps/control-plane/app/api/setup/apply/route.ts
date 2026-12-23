import { z } from 'zod';
import {
  previewInputSchema,
  signPreview,
} from '../../../../src/http/configuration-preview';
import { timingSafeEqual } from 'node:crypto';

import {
  canonicalConfigHash,
  canonicalConfigJson,
  loadAgentOsConfig,
} from '@agentos/core';

import { controlPlaneService } from '../../../../src/application/runtime';
import { ServiceError } from '../../../../src/application/control-plane-service';
import {
  handleApi,
  MAX_CONFIG_APPLY_BODY_BYTES,
} from '../../../../src/http/api';
import { requireApiAuthentication } from '../../../../src/http/authenticated';
import {
  configurationProjectionSchema,
  previewTargetSchema,
  idempotencyKey,
} from '../../../../src/http/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const setupApplySchema = previewInputSchema.extend({
  preview: previewTargetSchema.extend({
    signature: z.string().regex(/^[a-f0-9]{64}$/),
  }),
});

// The preconditions come from the reviewed revision, never a fresh read at Apply.
export function POST(request: Request): Promise<Response> {
  return handleApi(
    request,
    {
      authorize: () => requireApiAuthentication(request),
      body: setupApplySchema,
      output: configurationProjectionSchema,
      successStatus: 201,
      maxBodyBytes: MAX_CONFIG_APPLY_BODY_BYTES,
    },
    async (body) => {
      const { preview } = body;
      if (
        !timingSafeEqual(
          Buffer.from(preview.signature, 'hex'),
          Buffer.from(signPreview(body, preview), 'hex'),
        )
      )
        throw new ServiceError(
          'invalid_preview',
          'The configuration or project changed. Preview changes again.',
          409,
        );
      let config;
      let canonicalConfig: string;
      let digest: string;
      try {
        config = loadAgentOsConfig(body.yaml);
        canonicalConfig = canonicalConfigJson(config);
        digest = canonicalConfigHash(config);
      } catch (error) {
        throw new ServiceError(
          'invalid_configuration',
          error instanceof Error
            ? error.message.slice(0, 2_000)
            : 'invalid configuration',
          422,
        );
      }
      const service = controlPlaneService();
      const result = await service.applyConfiguration(idempotencyKey(request), {
        canonicalConfig,
        digest,
        expectedRevision: preview.fromRevision,
        expectedDigest: preview.fromDigest,
        projectId: preview.projectId,
        ...(preview.repositorySha
          ? { expectedRepositorySha: preview.repositorySha }
          : {}),
      });
      return {
        projectId: result.projectId,
        revision: result.revision,
        digest: result.digest,
        appliedAt: result.appliedAt,
        provenance: result.provenance,
      };
    },
  );
}
