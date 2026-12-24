'use client';
import { useState, useSyncExternalStore } from 'react';
import type { AlphaRecord, AlphaEvidence } from '@agentos/core';
import { ReviewImages } from './delivery-review';
import { notifyAlphaChange } from './alpha-progress';
import { AlphaAppControl } from './alpha-app-control';
import { Button } from './button';

const subscribe = () => () => {};
export function AlphaReview({
  record,
  evidence,
  previous,
  home = false,
  canRunApp = false,
}: {
  record: AlphaRecord;
  evidence: AlphaEvidence | null;
  previous?: { runId: string; sha: string } | undefined;
  home?: boolean;
  canRunApp?: boolean;
}) {
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const [feedback, setFeedback] = useState(record.discovery?.suggestion ?? '');
  const [observation, setObservation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { plan, finalRunId, finalSha, projectId } = record;
  const status =
    !evidence && (record.status === 'ready' || record.status === 'manual')
      ? 'failed'
      : record.status;
  async function decide(action: string, fields: object = {}) {
    if (busy) return;
    setBusy(true);
    try {
      const res = await fetch('/api/alpha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          key: crypto.randomUUID(),
          revision: record.revision,
          action,
          ...fields,
        }),
      });
      if (!res.ok)
        throw new Error((await res.json()).error?.message ?? 'Action refused.');
      notifyAlphaChange();
      if (action === 'revise')
        location.assign(
          '/projects/' + encodeURIComponent(projectId) + '#alpha',
        );
      if (action !== 'revise' || !home) location.reload();
    } catch (e) {
      setBusy(false);
      setError(e instanceof Error ? e.message : 'Refresh and try again.');
    }
  }
  if (
    !plan ||
    ![
      'running',
      'authorized',
      'activating',
      'verifying',
      'failed',
      'manual',
      'paused',
      'ready',
      'accepted',
    ].includes(status)
  )
    return null;
  const remaining = evidence?.checks.find(
    (c) => c.kind === 'manual' && c.passed === null,
  );
  const reviewable = [
    'manual',
    'paused',
    'ready',
    'failed',
    'accepted',
  ].includes(status);
  const screenshots = evidence && finalRunId && finalSha && (
    <div className="alpha-details review-preview">
      <p>Use the screenshots for a quick review or replay a short test here.</p>
      <ReviewImages
        current={{ runId: finalRunId, sha: finalSha }}
        previous={previous}
      />
    </div>
  );
  return (
    <section
      className="alpha-details alpha-review"
      aria-label="Alpha evidence"
      inert={!ready || busy}
    >
      <div className="alpha-details">
        <div className="section-heading">
          {(home || status !== record.status) && (
            <h3>
              {status === 'ready'
                ? 'Ready for review'
                : status === 'manual'
                  ? 'Needs your test'
                  : status === 'accepted'
                    ? 'Alpha accepted'
                    : status === 'failed'
                      ? 'Verification failed'
                      : status === 'paused'
                        ? 'Work paused'
                        : status === 'verifying'
                          ? 'Awaiting verification'
                          : 'Delivery in progress'}
            </h3>
          )}
          <strong>
            {evidence?.checks.filter((c) => c.passed).length ?? 0} of{' '}
            {plan.journeys.length}{' '}
            {plan.journeys.length === 1 ? 'journey' : 'journeys'} verified
          </strong>
        </div>
        {home && (
          <a href={'/projects/' + encodeURIComponent(projectId) + '#alpha'}>
            {plan.summary} · View plan
          </a>
        )}
        {record.discovery && (
          <p>
            <strong>Worker suggestion</strong> · {record.discovery.suggestion}{' '}
            Review or edit the suggestion under Request a scope change. Work
            remains paused.
          </p>
        )}
        {home && record.message && <p>{record.message}</p>}
        {evidence && finalRunId && finalSha && (
          <>
            <div>
              Baseline · {evidence.baseline} ·{' '}
              <a href={'/runs/' + encodeURIComponent(finalRunId)}>
                Revision {finalSha.slice(0, 10)}
              </a>
            </div>
            {canRunApp && (
              <AlphaAppControl
                inline={!home}
                key={finalRunId + finalSha}
                projectId={projectId}
                runId={finalRunId}
                sha={finalSha}
              />
            )}
            <div className="alpha-checks">
              {plan.journeys.map((journey) => {
                const check = evidence.checks.find((c) => c.id === journey.id);
                const title = (
                  <strong>
                    {!check
                      ? 'Missing evidence'
                      : check.passed === null
                        ? 'Needs test'
                        : check.passed
                          ? 'Passed'
                          : 'Failed'}{' '}
                    · {journey.outcome}
                  </strong>
                );
                const proof = (
                  <div>
                    <p>{journey.sample}</p>
                    {journey.manual && <p>{journey.manual.procedure}</p>}
                    {check && (
                      <>
                        <p>Expected · {check.expected}</p>
                        <p>Observed · {check.observed}</p>
                      </>
                    )}
                  </div>
                );
                return check?.passed && !journey.manual ? (
                  <details key={journey.id}>
                    <summary>{title}</summary>
                    {proof}
                  </details>
                ) : (
                  <div className="alpha-mile" key={journey.id}>
                    {title}
                    {proof}
                  </div>
                );
              })}
            </div>
            {plan.exclusions.length > 0 && (
              <p>Out of scope · {plan.exclusions.join(', ')}</p>
            )}
            {status === 'manual' && remaining && (
              <>
                <label>
                  Test result for {remaining.id}
                  <textarea
                    maxLength={1000}
                    value={observation}
                    onChange={(e) => setObservation(e.target.value)}
                  />
                </label>
                {[true, false].map((passed) => (
                  <Button
                    key={String(passed)}
                    variant={passed ? 'primary' : 'secondary'}
                    disabled={!observation.trim()}
                    onClick={() =>
                      decide('observe', {
                        sha: finalSha,
                        journeyId: remaining.id,
                        passed,
                        observed: observation,
                      })
                    }
                  >
                    {passed ? 'Record passing test' : 'Record failed test'}
                  </Button>
                ))}
              </>
            )}
          </>
        )}
        {!evidence && status === 'failed' && !record.message && (
          <p>
            Matching evidence is unavailable. Check the branch and refresh after
            reconciliation.
          </p>
        )}
        {record.status === 'failed' && (
          <Button variant="secondary" onClick={() => decide('recheck')}>
            Retry verification
          </Button>
        )}
        {reviewable && status !== 'accepted' && (
          <Button
            disabled={status !== 'ready' || !evidence}
            onClick={() => decide('accept', { sha: finalSha })}
          >
            Accept alpha
          </Button>
        )}
        {reviewable && (
          <details>
            <summary>Request a scope change</summary>
            <label>
              What should change in this alpha?
              <textarea
                value={feedback}
                maxLength={1000}
                onChange={(e) => setFeedback(e.target.value)}
              />
            </label>
            <Button
              disabled={!feedback.trim()}
              onClick={() => decide('revise', { reason: feedback })}
            >
              Draft scope change
            </Button>
          </details>
        )}
        {error && <p role="alert">{error}</p>}
      </div>
      {home || !canRunApp
        ? screenshots
        : screenshots && (
            <details>
              <summary>Screenshots and guided tests</summary>
              {screenshots}
            </details>
          )}
    </section>
  );
}
