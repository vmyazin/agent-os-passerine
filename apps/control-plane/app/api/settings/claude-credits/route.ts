import { z } from 'zod';
import { ServiceError } from '../../../../src/application/control-plane-service';
import { confirmLocalClaudeCredits } from '../../../../src/application/local-subscriptions';
import { handleApi } from '../../../../src/http/api';
import { requireSessionAuthentication } from '../../../../src/http/authenticated';

export function POST(request: Request) {
  return handleApi(
    request,
    {
      authorize: () => {
        requireSessionAuthentication(request);
      },
      body: z.object({ paidCreditsDisabled: z.literal(true) }).strict(),
      output: z.object({ connected: z.literal(true) }).strict(),
    },
    async () => {
      if (!(await confirmLocalClaudeCredits(process.env))) {
        throw new ServiceError(
          'claude_unavailable',
          'Could not confirm this Claude subscription. Check your connection and try again.',
          409,
        );
      }
      return { connected: true };
    },
  );
}
