import { controlPlaneService } from '../../../../../src/application/runtime';
import { handleApi } from '../../../../../src/http/api';
import { requireApiAuthentication } from '../../../../../src/http/authenticated';
import {
  backlogProjectionSchema,
  changeBacklogSchema,
  boundedPathId,
} from '../../../../../src/http/contracts';

export function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  return handleApi(
    request,
    {
      authorize: () => requireApiAuthentication(request),
      body: changeBacklogSchema,
      output: backlogProjectionSchema,
    },
    async (body) => {
      const { id } = await context.params;
      return controlPlaneService().changeBacklog(
        boundedPathId(id),
        body.itemId,
        body.revision,
        body.change,
      );
    },
  );
}
