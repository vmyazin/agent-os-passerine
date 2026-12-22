// src/ui/backlog-forms.tsx
'use client';

import { useState, useSyncExternalStore } from 'react';
import { Button } from './button';

async function post(url: string, body: object): Promise<string | undefined> {
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
  if (response.ok) return undefined;
  const parsed = (await response.json().catch(() => ({}))) as {
    error?: { message?: string };
  };
  return typeof parsed.error?.message === 'string'
    ? parsed.error.message
    : 'The request was refused.';
}

/** Pausing stops the next dispatch; it never touches work already running. */
export function BacklogStatusAction({
  backlogId,
  status,
}: {
  readonly backlogId: string;
  readonly status: 'active' | 'paused' | 'completed';
}) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  if (status === 'completed') return null;
  const next = status === 'active' ? 'paused' : 'active';
  const submit = async () => {
    if (pending) return;
    setPending(true);
    setMessage('');
    const failure = await post(`/api/backlogs/${backlogId}/status`, {
      status: next,
    });
    if (failure === undefined) location.reload();
    else {
      setMessage(failure);
      setPending(false);
    }
  };
  return (
    <span className="backlog-status-action">
      <Button
        variant="secondary"
        disabled={pending}
        onClick={() => void submit()}
      >
        {status === 'active' ? 'Pause' : 'Resume'}
      </Button>
      <span aria-live="polite">{message}</span>
    </span>
  );
}

/**
 * Removing a backlog created by mistake. Only offered while no item has
 * produced a run -- after that the backlog is a record of work that
 * happened, and pausing is the way to stop it.
 */
export function DeleteBacklogAction({
  backlogId,
  deletable,
}: {
  readonly backlogId: string;
  readonly deletable: boolean;
}) {
  const [confirming, setConfirming] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  if (!deletable) return null;
  const submit = async () => {
    if (pending) return;
    setPending(true);
    const response = await fetch(`/api/backlogs/${backlogId}`, {
      method: 'DELETE',
    });
    if (response.ok) {
      location.reload();
      return;
    }
    const body = (await response.json().catch(() => ({}))) as {
      error?: { message?: string };
    };
    setMessage(body.error?.message ?? 'The request was refused.');
    setPending(false);
  };
  return (
    <span className="backlog-status-action">
      {confirming ? (
        <>
          <Button disabled={pending} onClick={() => void submit()}>
            {pending ? 'Deleting…' : 'Confirm delete'}
          </Button>
          <Button
            variant="secondary"
            disabled={pending}
            onClick={() => setConfirming(false)}
          >
            Keep
          </Button>
        </>
      ) : (
        <Button variant="secondary" onClick={() => setConfirming(true)}>
          Delete
        </Button>
      )}
      <span aria-live="polite">{message}</span>
    </span>
  );
}

// Both the create and edit buttons can paint before React attaches their
// click handlers. Enable them only once the client takes over.
const subscribe = () => () => {};
const clientReady = () => true;
const serverReady = () => false;

/**
 * Writing the list once is the whole point of a backlog, so the form takes
 * every item up front rather than making the operator add them one request
 * at a time.
 */
export function CreateBacklogForm({
  projectId,
}: {
  readonly projectId: string;
}) {
  const interactive = useSyncExternalStore(subscribe, clientReady, serverReady);
  const [paused, setPaused] = useState(false);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [items, setItems] = useState<
    readonly { readonly title: string; readonly description: string }[]
  >([
    { title: '', description: '' },
    { title: '', description: '' },
  ]);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');

  const filled = items.filter(
    (item) => item.title.trim() !== '' && item.description.trim() !== '',
  );
  const ready = title.trim() !== '' && filled.length > 0;

  const submit = async () => {
    if (pending || !ready) return;
    setPending(true);
    setMessage('Creating…');
    const failure = await post('/api/backlogs', {
      projectId,
      title: title.trim(),
      paused,
      // Half-written rows are drafts, not items: sending them would create
      // work nobody described.
      items: filled.map((item) => ({
        title: item.title.trim(),
        description: item.description.trim(),
      })),
    });
    if (failure === undefined) location.reload();
    else {
      setMessage(failure);
      setPending(false);
    }
  };

  if (!open)
    return (
      <Button
        variant="secondary"
        disabled={!interactive}
        onClick={() => setOpen(true)}
      >
        Create a backlog
      </Button>
    );

  return (
    <div className="backlog-create">
      <p className="start-run-hint">
        Each task builds on the previous delivery. You approve tasks
        individually unless you delegate the milestone. A failed task pauses the
        backlog.
      </p>
      <label>
        Backlog title
        <input
          maxLength={200}
          onChange={(event) => setTitle(event.target.value)}
          value={title}
        />
      </label>
      <ol className="backlog-create-items">
        {items.map((item, index) => (
          <li key={index}>
            <input
              aria-label={`Item ${String(index + 1)} title`}
              maxLength={200}
              onChange={(event) =>
                setItems((current) =>
                  current.map((entry, position) =>
                    position === index
                      ? { ...entry, title: event.target.value }
                      : entry,
                  ),
                )
              }
              placeholder="What to build"
              value={item.title}
            />
            <textarea
              aria-label={`Item ${String(index + 1)} description`}
              maxLength={10_000}
              onChange={(event) =>
                setItems((current) =>
                  current.map((entry, position) =>
                    position === index
                      ? { ...entry, description: event.target.value }
                      : entry,
                  ),
                )
              }
              placeholder="What it should do when it is done"
              rows={2}
              value={item.description}
            />
          </li>
        ))}
      </ol>
      <label>
        <input
          type="checkbox"
          checked={paused}
          onChange={(e) => setPaused(e.target.checked)}
        />{' '}
        Start paused to review or delegate this milestone
      </label>
      <div className="button-row">
        <Button
          variant="secondary"
          disabled={items.length >= 50}
          onClick={() =>
            setItems((current) => [...current, { title: '', description: '' }])
          }
        >
          Add item
        </Button>
        <Button disabled={pending || !ready} onClick={() => void submit()}>
          {pending ? 'Creating…' : `Create backlog (${String(filled.length)})`}
        </Button>
        <Button
          variant="secondary"
          disabled={pending}
          onClick={() => setOpen(false)}
        >
          Cancel
        </Button>
      </div>
      <p aria-live="polite">{message}</p>
    </div>
  );
}

export function BacklogItemActions({
  backlogId,
  revision,
  item,
  up,
  down,
  canRecover,
}: {
  backlogId: string;
  revision: number;
  item: import('../application/control-plane-service').BacklogProjection['items'][number];
  up: boolean;
  down: boolean;
  canRecover: boolean;
}) {
  const [edit, setEdit] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [title, setTitle] = useState(item.title);
  const [description, setDescription] = useState(item.description);
  const [saving, setSaving] = useState(false);
  const ready = useSyncExternalStore(subscribe, clientReady, serverReady);
  const pending = saving || !ready;
  const [message, setMessage] = useState('');
  const send = async (action: 'edit' | 'up' | 'down' | 'retry' | 'skip') => {
    if (pending) return;
    setSaving(true);
    const failure = await post(
      `/api/backlogs/${encodeURIComponent(backlogId)}/items`,
      {
        revision,
        itemId: item.id,
        change: action === 'edit' ? { action, title, description } : { action },
      },
    ).catch(() => 'Connection lost. Refresh to check the queue.');
    if (!failure) location.reload();
    else {
      setSaving(false);
      setMessage(failure);
    }
  };
  const previous = item.attempts.filter((id) => id !== item.runId);
  const editable = item.status === 'pending';
  const recover = item.status === 'failed' && canRecover;
  if (!editable && !recover && previous.length === 0) return null;
  return (
    <div
      className="backlog-actions"
      role="group"
      aria-label={`Actions for ${item.title}`}
    >
      {previous.map((id, i) => (
        <a key={id} href={`/runs/${encodeURIComponent(id)}`}>
          Attempt {i + 1}
        </a>
      ))}
      {edit ? (
        <div className="backlog-create">
          <label>
            Task title
            <input
              value={title}
              maxLength={200}
              onChange={(e) => setTitle(e.target.value)}
            />
          </label>
          <label>
            Expected outcome
            <textarea
              rows={3}
              maxLength={10000}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </label>
          <div className="button-row">
            <Button
              size="sm"
              disabled={pending || !title.trim() || !description.trim()}
              onClick={() => void send('edit')}
            >
              Save changes
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => {
                setEdit(false);
                setTitle(item.title);
                setDescription(item.description);
                setMessage('');
              }}
            >
              Cancel
            </Button>
          </div>
        </div>
      ) : confirm ? (
        <>
          <span>
            {recover
              ? 'Skip this task and resume the queue?'
              : 'Skip this task permanently?'}
          </span>
          <Button
            size="sm"
            disabled={pending}
            onClick={() => void send('skip')}
          >
            Confirm skip
          </Button>
          <Button
            size="sm"
            variant="secondary"
            disabled={pending}
            onClick={() => setConfirm(false)}
          >
            Keep task
          </Button>
        </>
      ) : (
        <>
          {editable && (
            <>
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() => setEdit(true)}
              >
                Edit
              </Button>
              {up && (
                <Button
                  size="sm"
                  variant="quiet"
                  disabled={pending}
                  onClick={() => void send('up')}
                >
                  Move up
                </Button>
              )}
              {down && (
                <Button
                  size="sm"
                  variant="quiet"
                  disabled={pending}
                  onClick={() => void send('down')}
                >
                  Move down
                </Button>
              )}
            </>
          )}
          {recover && (
            <Button
              size="sm"
              disabled={pending}
              onClick={() => void send('retry')}
            >
              Retry and resume
            </Button>
          )}
          {(editable || recover) && (
            <Button
              size="sm"
              variant="quiet"
              disabled={pending}
              onClick={() => setConfirm(true)}
            >
              Skip
            </Button>
          )}
        </>
      )}
      <span role="status">{message}</span>
    </div>
  );
}
