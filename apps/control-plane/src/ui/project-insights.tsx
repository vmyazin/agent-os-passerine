'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { InsightsView } from '../application/project-insights';
import { Button } from './button';
import { formatDisplayDate, formatDisplayDateTime } from './format-timestamp';
import { supervise } from './milestone';

type View = Extract<InsightsView, { unreadable: false }>;
type Item = View['items'][number];
type Act = (body: object, busy: string, done?: string) => Promise<boolean>;

function Insight({
  item,
  act,
  disabled,
  timeZone,
}: {
  item: Item;
  act: Act;
  disabled: boolean;
  timeZone: string;
}) {
  const [draft, setDraft] = useState<string>();
  const held = item.status === 'active' && item.concern;
  const review = (review: object) =>
    act(
      {
        action: 'insight-review',
        insightId: item.id,
        seen: item.text,
        review,
      },
      'Saving…',
    );
  return (
    <li className="insight">
      {item.concern && item.status !== 'dismissed' && (
        <p className="insight-concern">
          <strong>{held ? 'Held back from new runs.' : 'Check this.'}</strong>{' '}
          {item.concern}
        </p>
      )}
      {draft === undefined ? (
        <p className="insight-text">{item.text}</p>
      ) : (
        <label>
          Edit insight
          <textarea
            autoFocus
            rows={2}
            maxLength={240}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
          />
        </label>
      )}
      {item.replaces && item.status === 'suggested' && (
        <p>Replaces: {item.replaces}</p>
      )}
      <p className="insight-source">
        From{' '}
        {item.sources.map((source, index) => (
          <span key={source.id}>
            {index > 0 && ', '}
            <a href={source.href}>
              {source.type === 'decision'
                ? 'your answer to “' + source.title + '”'
                : source.type === 'plan'
                  ? 'the approved plan “' + source.title + '”'
                  : source.title}
            </a>
          </span>
        ))}
        {' · '}
        {item.agent}, {formatDisplayDate(item.createdAt, timeZone)}
        {item.edited && ' · Edited by ' + (item.reviewedBy ?? 'you')}
      </p>
      {item.edited && (
        <p className="insight-source">Original: {item.original}</p>
      )}
      <div className="insight-actions">
        {draft !== undefined ? (
          <>
            <Button
              size="sm"
              disabled={disabled || !draft.trim()}
              onClick={async () => {
                if (await review({ decision: 'accept', text: draft }))
                  setDraft(undefined);
              }}
            >
              {item.status === 'active' ? 'Save' : 'Save and accept'}
            </Button>
            <Button
              size="sm"
              variant="quiet"
              onClick={() => setDraft(undefined)}
            >
              Cancel
            </Button>
          </>
        ) : item.status === 'dismissed' ? (
          <Button
            size="sm"
            variant="secondary"
            disabled={disabled}
            onClick={() => void review({ decision: 'accept', text: item.text })}
          >
            Restore
          </Button>
        ) : (
          <>
            {(item.status === 'suggested' || held) && (
              <Button
                size="sm"
                disabled={disabled}
                onClick={() =>
                  void review({ decision: 'accept', text: item.text })
                }
              >
                {held ? 'Keep' : 'Accept'}
              </Button>
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={disabled}
              onClick={() => setDraft(item.text)}
            >
              Edit
            </Button>
            <Button
              size="sm"
              variant="quiet"
              disabled={disabled}
              onClick={() => void review({ decision: 'dismiss' })}
            >
              {item.status === 'suggested' ? 'Dismiss' : 'Remove'}
            </Button>
          </>
        )}
      </div>
    </li>
  );
}

function Learning({
  view,
  act,
  disabled,
  timeZone,
}: {
  view: View;
  act: Act;
  disabled: boolean;
  timeZone: string;
}) {
  const [selected, setSelected] = useState(view.agents[0]?.modelId ?? '');
  const { learning, request } = view;
  const check = () =>
    act(
      { action: 'insight-check' },
      'Reading approved work. This can take two minutes…',
      'Up to date.',
    );
  if (!learning?.available) {
    const agent = view.agents.find((a) => a.modelId === selected);
    return (
      <div className="insight-learning">
        {learning && (
          <p>
            <strong>Paused.</strong> {learning.name} is unavailable or no longer
            selected.
          </p>
        )}
        {agent ? (
          <>
            <label>
              Agent
              <select
                value={selected}
                onChange={(e) => setSelected(e.target.value)}
              >
                {view.agents.map((a) => (
                  <option key={a.modelId} value={a.modelId}>
                    {a.label}
                    {a.billing === 'metered' ? ' · Metered API' : ''}
                  </option>
                ))}
              </select>
            </label>
            <p>
              Sends your decisions, approved plans, answers and completed run
              requests to this agent, up to 6 automatic requests a day.{' '}
              {agent.billing === 'metered'
                ? 'You’ll be charged for tokens used.'
                : 'Uses your subscription. No paid fallback.'}
            </p>
            <div className="insight-actions">
              <Button
                size="sm"
                disabled={disabled}
                onClick={async () => {
                  if (
                    await act(
                      {
                        action: 'insight-learning',
                        agent: {
                          modelId: agent.modelId,
                          billing: agent.billing,
                        },
                      },
                      'Turning on…',
                    )
                  )
                    await check();
                }}
              >
                Turn on insights
              </Button>
              {learning && (
                <Button
                  size="sm"
                  variant="quiet"
                  disabled={disabled}
                  onClick={() =>
                    void act(
                      { action: 'insight-learning', agent: null },
                      'Turning off…',
                    )
                  }
                >
                  Turn off
                </Button>
              )}
            </div>
          </>
        ) : (
          <p>
            <a href="/settings#connections">Connect an agent in Settings</a> to
            turn on insights.
          </p>
        )}
      </div>
    );
  }
  return (
    <div className="insight-learning">
      <p>
        On with {learning.name}
        {learning.billing === 'metered' && ' · Metered API'}
        {request &&
          ' · Last check ' + formatDisplayDateTime(request.at, timeZone)}
      </p>
      {request?.status === 'failed' && (
        <p className="insight-concern">
          {request.message} It won’t retry until there is new work or you choose
          Check now.
        </p>
      )}
      <div className="insight-actions">
        <Button
          size="sm"
          variant="secondary"
          disabled={disabled || request?.status === 'running'}
          onClick={() => void check()}
        >
          {request?.status === 'running' ? 'Checking…' : 'Check now'}
        </Button>
        <Button
          size="sm"
          variant="quiet"
          disabled={disabled}
          onClick={() =>
            void act(
              { action: 'insight-learning', agent: null },
              'Turning off…',
              'Off. Accepted insights stay in use.',
            )
          }
        >
          Turn off
        </Button>
      </div>
    </div>
  );
}

const outcomes: Record<string, string> = {
  waiting: 'Review the suggestions you have before checking for more.',
  running: 'A check is already running.',
  failed: 'The check did not finish.',
};

export function ProjectInsights({
  projectId,
  view,
  timeZone,
}: {
  projectId: string;
  view: InsightsView;
  timeZone: string;
}) {
  const router = useRouter();
  const [refreshing, refresh] = useTransition();
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const act: Act = async (body, busy, done = '') => {
    setSaving(true);
    setMessage(busy);
    try {
      const result = (await supervise({ projectId, ...body })) as {
        status?: string;
      };
      setMessage(outcomes[result.status ?? ''] ?? done);
      return true;
    } catch (error) {
      setMessage((error as Error).message);
      return false;
    } finally {
      setSaving(false);
      // Refresh in place so the panel stays open between decisions.
      refresh(() => router.refresh());
    }
  };
  const disabled = saving || refreshing;
  const list = (items: Item[]) => (
    <ul>
      {items.map((item) => (
        <Insight
          key={item.id}
          item={item}
          act={act}
          disabled={disabled}
          timeZone={timeZone}
        />
      ))}
    </ul>
  );
  const group = (title: string, items: Item[]) =>
    items.length > 0 && (
      <>
        <h4>{title}</h4>
        {list(items)}
      </>
    );
  const items = view.unreadable ? [] : view.items;
  const dismissed = items.filter((item) => item.status === 'dismissed');
  return (
    <section className="insights" aria-labelledby="insights-title">
      <h3 id="insights-title">Insights from your work</h3>
      <p>
        A model writes these from approved plans, your answers and completed
        runs. New runs get only the ones you accept. Your decisions above take
        precedence.
      </p>
      {view.unreadable ? (
        <p className="insight-concern">
          Saved insights could not be read, so new runs won’t receive them. Your
          decisions are unaffected.
        </p>
      ) : (
        <>
          {group(
            'To review',
            items.filter(
              (item) =>
                item.status === 'suggested' ||
                (item.status === 'active' && item.concern),
            ),
          )}
          {group(
            'Used in new runs',
            items.filter((item) => item.status === 'active' && !item.concern),
          )}
          {view.learning?.available && !items.length && (
            <p>
              No insights yet. They appear after a plan or run adds something
              worth keeping.
            </p>
          )}
          {dismissed.length > 0 && (
            <details>
              <summary>Dismissed · {dismissed.length}</summary>
              {list(dismissed)}
            </details>
          )}
          <Learning
            view={view}
            act={act}
            disabled={disabled}
            timeZone={timeZone}
          />
        </>
      )}
      <span role="status">{message}</span>
    </section>
  );
}
