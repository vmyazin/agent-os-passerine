import { expect, it } from 'vitest';
import { ServiceError } from './control-plane-service';
import { verificationFailure } from './alpha-verification';
import { assertDeliverablePage } from '../local-system/page-resources';

it('names the page rule and does not suggest a pointless retry', () => {
  let refused: unknown;
  try {
    assertDeliverablePage('<script src="private-app.js"></script>');
  } catch (error) {
    refused = error;
  }
  const message = verificationFailure(refused, 'delivery');
  expect(message).toMatch(/separate script or stylesheet files/);
  expect(message).toMatch(/Start a fresh brief/);
  expect(message).not.toMatch(/private-app|Chromium|then retry/i);
});

it('keeps an owner-facing cause and reports only the stage for any other error', () => {
  expect(
    verificationFailure(
      new ServiceError('capture_busy', 'Another preview is rendering.', 429),
      'screenshots',
    ),
  ).toBe(
    'Verification could not finish. Another preview is rendering. Then retry verification.',
  );
  const leak = '/Users/owner/private <p>Page</p>';
  for (const error of [
    new Error('git failed: ' + leak),
    new ServiceError('unexpected', leak, 500),
    leak,
  ]) {
    const message = verificationFailure(error, 'journeys');
    expect(message).toMatch(/planned checks did not finish/);
    expect(message).not.toMatch(/owner|private|Page/);
  }
});
