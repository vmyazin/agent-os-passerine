import { createHash } from 'node:crypto';

import {
  isoTimestamp,
  type ArtifactCapabilityClaims,
  type DomainRepository,
} from '@agentos/core';

import { ArtifactStoreAdapterError } from './errors.js';

export interface ArtifactCapabilityQuotaConsumption {
  readonly operationId: string;
  readonly bytes: number;
  readonly now: Date;
}

export interface ArtifactCapabilityQuotaStore {
  consume(
    claims: ArtifactCapabilityClaims,
    consumption: ArtifactCapabilityQuotaConsumption,
  ): Promise<void>;
}

/**
 * Binds a quota row to the authority a capability carries -- who it is for,
 * what it may reach, and how much of it. Deliberately excludes the validity
 * window: a locally staged runtime session is replayed by re-minting the same
 * grant (same nonce, from the same idempotency key) with a fresh `issuedAt`,
 * and hashing the window here would make that replay look like a stranger
 * against its own row -- every write denied as if the quota were spent. The
 * window is still enforced, since each consume checks `now` against the
 * presented `notBefore`/`expiresAt` before the row is touched, and only the
 * issuer's key can mint one, so a re-issue buys time without buying back the
 * calls or bytes the row has already counted.
 */
function claimsFingerprint(claims: ArtifactCapabilityClaims): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        claims.purpose,
        claims.audience,
        [...claims.methods],
        claims.projectId,
        claims.runId,
        claims.stepId,
        claims.prefix ?? null,
        claims.maxBytes,
        claims.maxCalls,
        claims.maxCumulativeBytes,
        claims.nonce,
      ]),
      'utf8',
    )
    .digest('hex');
}

export function createDomainArtifactCapabilityQuotaStore(
  repository: DomainRepository,
): ArtifactCapabilityQuotaStore {
  return Object.freeze({
    async consume(
      claims: ArtifactCapabilityClaims,
      consumption: ArtifactCapabilityQuotaConsumption,
    ): Promise<void> {
      const result = await repository.consumeArtifactCapabilityQuota({
        purpose: claims.purpose,
        audience: claims.audience,
        nonce: claims.nonce,
        fingerprint: claimsFingerprint(claims),
        operationId: consumption.operationId,
        bytes: consumption.bytes,
        maxCalls: claims.maxCalls,
        maxCumulativeBytes: claims.maxCumulativeBytes,
        notBefore: isoTimestamp(claims.notBefore),
        expiresAt: isoTimestamp(claims.expiresAt),
        now: isoTimestamp(consumption.now.toISOString()),
      });
      if (!result.allowed) {
        // A refusal has three causes and one return value, so name the one
        // that applies. An agent told "quota exhausted" for a capability that
        // simply expired retries until its turns run out; an operator reading
        // the feed draws the same wrong conclusion.
        const now = consumption.now.getTime();
        const expired = now >= Date.parse(claims.expiresAt);
        const notYetValid = now < Date.parse(claims.notBefore);
        throw new ArtifactStoreAdapterError(
          'artifact_quota_exhausted',
          expired
            ? 'artifact capability has expired'
            : notYetValid
              ? 'artifact capability is not valid yet'
              : `artifact capability quota exhausted after ${String(
                  result.calls,
                )} of ${String(claims.maxCalls)} calls and ${String(
                  result.cumulativeBytes,
                )} of ${String(claims.maxCumulativeBytes)} bytes`,
          429,
        );
      }
    },
  });
}
