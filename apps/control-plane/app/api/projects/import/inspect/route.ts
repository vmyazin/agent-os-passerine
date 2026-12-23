import { briefAgents } from '../../../../../src/application/repository-brief';
import { controlPlaneService } from '../../../../../src/application/runtime';
import { handleApi } from '../../../../../src/http/api';
import { requireApiAuthentication } from '../../../../../src/http/authenticated';
import {
  projectSourceImportInputSchema,
  projectSourceInspectionSchema,
} from '../../../../../src/http/contracts';

export function POST(request: Request): Promise<Response> {
  let browser = false;
  return handleApi(
    request,
    {
      authorize: () => {
        browser = requireApiAuthentication(request).kind === 'session';
      },
      body: projectSourceImportInputSchema,
      output: projectSourceInspectionSchema,
    },
    async (body) => {
      const service = controlPlaneService();
      const inspection = await service.inspectProjectSource(
        body.kind === 'github'
          ? body
          : {
              kind: 'local',
              localPath: body.localPath,
              ...(body.defaultBranch !== undefined
                ? { defaultBranch: body.defaultBranch }
                : {}),
            },
      );
      if (!browser) return inspection;
      // Connection discovery must never prevent a plain import.
      const agents = await service
        .getRunModelSettings()
        .then((models) => briefAgents(models))
        .catch(() => []);
      return { ...inspection, briefAgents: agents };
    },
  );
}
