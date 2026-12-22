import {
  configureLocalSetup,
  inspectLocalSetup,
  localSetupRequest,
} from '../../../../src/application/local-setup';
import { controlPlaneService } from '../../../../src/application/runtime';
import { handleApi } from '../../../../src/http/api';
import { requireSessionAuthentication } from '../../../../src/http/authenticated';
import { idempotencyKey } from '../../../../src/http/contracts';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function POST(request: Request): Promise<Response> {
  return handleApi(
    request,
    {
      authorize: () => requireSessionAuthentication(request),
      body: localSetupRequest,
    },
    async (input) =>
      input.action === 'inspect'
        ? inspectLocalSetup(controlPlaneService(), input.projectId, process.env)
        : configureLocalSetup(
            controlPlaneService(),
            input,
            process.env,
            idempotencyKey(request),
          ),
  );
}
