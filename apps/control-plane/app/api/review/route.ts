import {
  controlPlaneService,
  localWorkspacesRootFromEnv,
} from '../../../src/application/runtime';
import { repositoryFromEnv } from '../../../src/persistence/repository-factory';
import { handleApi } from '../../../src/http/api';
import { requireSessionAuthentication } from '../../../src/http/authenticated';
import {
  reviewRequest,
  reviewRevision,
} from '../../../src/local-system/review';

export function POST(request: Request) {
  return handleApi(
    request,
    {
      authorize: () => requireSessionAuthentication(request),
      body: reviewRequest,
    },
    async (input) =>
      reviewRevision(
        repositoryFromEnv(),
        await controlPlaneService().getRun(input.runId),
        input,
        localWorkspacesRootFromEnv(),
      ),
  );
}
