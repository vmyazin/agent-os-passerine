import type { AlphaJourney, AlphaRecord } from '@agentos/core';

function describe(journey: AlphaJourney) {
  const checks = journey.manual
    ? [journey.manual.procedure, journey.manual.expected]
    : journey.steps.map((s) =>
        s.action === 'click'
          ? 'Click ' + s.label
          : s.action === 'expect'
            ? s.label + ' = ' + s.value
            : 'Enter ' + s.value + ' in ' + s.label,
      );
  return [journey.outcome, journey.sample, ...checks].join(' · ');
}
function permissions(record: AlphaRecord) {
  return [
    record.source?.modelId,
    record.source?.command,
    ...new Set(record.plan?.tasks.map((t) => t.path)),
  ].join(' · ');
}
function allowance(record: AlphaRecord) {
  const limits = record.source?.subscription;
  return `${record.plan?.tasks.length} tasks · ${limits?.minutesPerAttempt} min per attempt · ${limits?.tasksPerDay} tasks per UTC day`;
}
function compare(before: string, after: string) {
  return before === after ? after + ' (unchanged)' : before + ' → ' + after;
}
export function AlphaComparison({
  prior,
  current,
  preserved,
}: {
  prior: AlphaRecord;
  current: AlphaRecord;
  preserved: string[];
}) {
  const before = prior.plan,
    after = current.plan,
    source = current.source;
  if (!before || !after || !source) return null;
  const ids = new Set([...before.journeys, ...after.journeys].map((j) => j.id));
  const changes = [...ids].flatMap((id) => {
    const old = before.journeys.find((j) => j.id === id),
      next = after.journeys.find((j) => j.id === id);
    if (
      old &&
      next &&
      describe(old) === describe(next) &&
      !!old.manual === !!next.manual
    )
      return [];
    return [
      <li key={id}>
        <strong>
          {!next ? 'Removed' : !old ? 'Added' : 'Changed'} check · {id}
        </strong>
        {old && (
          <p>
            Before ({old.manual ? 'manual' : 'automatic'}) · {describe(old)}
          </p>
        )}
        {next && (
          <p>
            Proposed ({next.manual ? 'manual' : 'automatic'}) · {describe(next)}
          </p>
        )}
      </li>,
    ];
  });
  return (
    <section className="alpha-details" aria-label="Scope changes">
      <h3>What changes with this approval</h3>
      {prior.discovery && (
        <p>
          <strong>Worker discovery</strong> · {prior.discovery.reason}
        </p>
      )}
      <p>{compare(before.summary, after.summary)}</p>
      <p>
        <strong>
          {preserved.length} {preserved.length === 1 ? 'task' : 'tasks'}{' '}
          preserved
        </strong>{' '}
        · {preserved.join(' · ')}{' '}
        {source.parentRunId ? (
          <a href={'/runs/' + encodeURIComponent(source.parentRunId)}>
            Continue from {source.sha.slice(0, 10)}
          </a>
        ) : (
          'Start from the configured baseline'
        )}
      </p>
      <p>
        <strong>
          {after.tasks.length} remaining{' '}
          {after.tasks.length === 1 ? 'task' : 'tasks'}
        </strong>{' '}
        · {after.tasks.map((t) => t.title).join(' → ')}
      </p>
      <p>
        Exclusions ·{' '}
        {compare(
          before.exclusions.join(', ') || 'None',
          after.exclusions.join(', ') || 'None',
        )}
      </p>
      <p>Access · {compare(permissions(prior), permissions(current))}</p>
      <p>
        Limits · {compare(allowance(prior), allowance(current))}. One new
        attempt per remaining task. Subscription quota is unknown. No paid
        fallback.
      </p>
      {changes.length ? (
        <ul>{changes}</ul>
      ) : (
        <p>All journey checks unchanged.</p>
      )}
    </section>
  );
}
