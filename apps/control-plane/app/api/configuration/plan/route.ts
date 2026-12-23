// app/api/configuration/plan/route.ts
import {
  previewInputSchema,
  signPreview,
} from '../../../../src/http/configuration-preview';

import { controlPlaneService } from '../../../../src/application/runtime';
import {
  handleApi,
  MAX_CONFIG_APPLY_BODY_BYTES,
} from '../../../../src/http/api';
import { requireApiAuthentication } from '../../../../src/http/authenticated';
import { configurationPlanSchema } from '../../../../src/http/contracts';

/**
 * What applying this YAML would change. Read-only: it writes nothing, spends
 * nothing, and never returns stored configuration values -- the diff's
 * `before` side is masked wherever a credential could live, the same rule the
 * configuration page renders by.
 */
export function POST(request: Request): Promise<Response> {
  return handleApi(
    request,
    {
      authorize: () => requireApiAuthentication(request),
      body: previewInputSchema,
      maxBodyBytes: MAX_CONFIG_APPLY_BODY_BYTES,
      output: configurationPlanSchema,
    },
    async (body) => {
      const plan = await controlPlaneService().planConfigurationChange(
        body.yaml,
        body.projectId,
      );
      return {
        ...plan,
        signature: plan.changed ? signPreview(body, plan) : null,
      };
    },
  );
}
