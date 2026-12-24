'use client';
import { useState, type ReactNode } from 'react';
import { useClientReady } from './use-client-ready';
import type { BacklogProjection } from '../application/control-plane-service';
import type { projectBrief } from '../application/supervision';
import { Button } from './button';
import type { RunModelOptionView } from './run-model-selector';

type Brief = Awaited<ReturnType<typeof projectBrief>>;
export async function supervise(body: object) {
  const response = await fetch('/api/supervision', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok)
    throw new Error(result.error?.message ?? 'Could not save changes.');
  return result;
}
export function Decisions({
  projectId,
  text,
  revision,
  toReview = 0,
  children,
}: {
  projectId: string;
  text: string;
  revision: number;
  toReview?: number;
  children?: ReactNode;
}) {
  const ready = useClientReady();
  const [message, setMessage] = useState('');
  return (
    <details inert={!ready} className="owner-panel">
      <summary>
        Project memory{' '}
        {text
          ? '· ' +
            revision +
            (revision === 1 ? ' saved revision' : ' saved revisions')
          : ''}
        {toReview > 0 &&
          ' · ' +
            toReview +
            (toReview === 1 ? ' insight' : ' insights') +
            ' to review'}
      </summary>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setMessage('Saving…');
          try {
            await supervise({
              action: 'memory',
              projectId,
              revision,
              text: new FormData(e.currentTarget).get('notes'),
            });
            location.reload();
          } catch (error) {
            setMessage((error as Error).message);
          }
        }}
      >
        <label>
          Decisions and constraints
          <textarea
            name="notes"
            maxLength={4000}
            rows={4}
            defaultValue={text}
            placeholder="Keep the interface keyboard accessible. Use local data only."
          />
        </label>
        <p>
          Shared with the agent on new feature runs. Leave out secrets. Changing
          this requires a fresh delegation.
        </p>
        <Button type="submit">Save decisions</Button>
        <span role="status">{message}</span>
      </form>
      {children}
    </details>
  );
}
export function MilestoneScope({
  queue,
  brief,
  agents,
}: {
  queue: BacklogProjection;
  brief: Brief;
  agents: readonly RunModelOptionView[];
}) {
  const link = brief.links.find((l) => l.id === queue.id);
  const config = brief.config;
  const ready = useClientReady();
  const [message, setMessage] = useState('');
  const grant = link?.grant;
  const [selected, setSelected] = useState('');
  const subscription =
    agents.find((a) => a.id === selected)?.subscriptionStatus !== undefined;
  const editable =
    queue.status === 'paused' &&
    queue.items.every((item) => item.status === 'pending');
  async function save(options: object | null) {
    setMessage('Saving…');
    try {
      await supervise({
        action: 'grant',
        id: queue.id,
        revision: queue.revision,
        options,
      });
      location.reload();
    } catch (error) {
      setMessage((error as Error).message);
    }
  }
  if (link?.origin)
    return (
      <p>
        Feedback on <a href={'/runs/' + link.origin}>the previous revision</a>.
        {queue.status === 'paused' &&
          !queue.pausedReason &&
          !queue.items.some((item) => item.runId) &&
          ' Resume to start a supervised change.'}
      </p>
    );
  if (!config || (!grant && !editable)) return null;
  return (
    <details inert={!ready} className="owner-panel">
      <summary>
        {grant ? 'Delegated to ' + grant.modelId : 'Delegate this milestone'}
      </summary>
      {grant && (
        <>
          <p>
            One attempt per task with {grant.command}. Expires {grant.expiresAt}
            . Pause to withdraw permission.
          </p>
          <ul>
            {grant.tasks.map((t) => (
              <li key={t.itemId}>
                {t.title} · {t.path} must include <code>{t.contains}</code>
              </li>
            ))}
          </ul>
          {queue.status === 'paused' && (
            <Button variant="secondary" onClick={() => void save(null)}>
              Return to supervised approval
            </Button>
          )}
        </>
      )}
      {editable && config.commands.length > 0 && (
        <form
          onChange={(e) => {
            if (
              e.target instanceof HTMLInputElement &&
              e.target.type === 'checkbox'
            )
              return;
            const consent = e.currentTarget.querySelector<HTMLInputElement>(
              'input[type="checkbox"]',
            );
            if (consent) consent.checked = false;
          }}
          onSubmit={(e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            void save({
              modelId: selected,
              configId: config.id,
              memoryRevision: brief.memoryRevision,
              command: form.get('command'),
              ...(!subscription
                ? {
                    perTaskMicrodollars: Math.round(
                      Number(form.get('limit')) * 1e6,
                    ),
                  }
                : {}),
              expiresAt: new Date(
                Date.now() + Number(form.get('hours')) * 3600000,
              ).toISOString(),
              checks: queue.items.map((item, i) => ({
                itemId: item.id,
                path: form.get('path' + i),
                contains: form.get('contains' + i),
              })),
            });
          }}
        >
          <p>
            Approve one file change per task on {config.path} at{' '}
            <code>{config.sha.slice(0, 10)}</code> and verified descendants.
            Each file must include the exact text you enter. The independent
            test suite still runs.
          </p>
          {queue.items.map((item, i) => (
            <fieldset key={item.id}>
              <legend>{item.title}</legend>
              <p>{item.description}</p>
              <label>
                Allowed file
                <input name={'path' + i} required placeholder="index.html" />
              </label>
              <label>
                Required text
                <input name={'contains' + i} required maxLength={256} />
              </label>
            </fieldset>
          ))}
          <label>
            Agent
            <select
              required
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">Choose an agent</option>
              {agents.map((a) => (
                <option key={a.id} disabled={!a.available} value={a.id}>
                  {a.label}
                  {a.available ? '' : ' · unavailable'}
                </option>
              ))}
            </select>
          </label>
          {selected && (
            <p>
              {subscription
                ? `Uses subscription quota. ${config.subscription.tasksPerDay} tasks per UTC day, ${config.subscription.minutesPerAttempt} minutes per attempt. No automatic paid fallback.`
                : 'Uses metered API billing for each task.'}
            </p>
          )}
          <label>
            Independent check
            <select name="command">
              {config.commands.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </label>
          {selected && !subscription && (
            <label>
              Budget per task ($)
              <input
                type="number"
                name="limit"
                min="0.01"
                step="0.01"
                max={config.limit / 1e6}
                defaultValue={config.limit / 1e6}
                required
              />
            </label>
          )}
          <label>
            Expires in hours
            <input
              type="number"
              name="hours"
              defaultValue="24"
              min="1"
              max="168"
              required
            />
          </label>
          <label>
            <input type="checkbox" required /> I authorize these tasks with this
            agent, including its quota or API costs, without individual
            specification approvals.
          </label>
          <Button type="submit">Approve scope</Button>
          <p>The queue stays paused until you resume it.</p>
        </form>
      )}
      <span role="status">{message}</span>
    </details>
  );
}
