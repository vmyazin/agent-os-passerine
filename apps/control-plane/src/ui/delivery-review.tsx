'use client';
import { useEffect, useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Image from 'next/image';
import { Button } from './button';
import { supervise } from './milestone';

type Delivery = { runId: string; sha: string };
type Capture = { desktop: string; mobile: string; capturedAt: string };
type Viewport = 'desktop' | 'mobile';
type Action =
  | { x: number; y: number }
  | { key: string }
  | { scroll: number }
  | { text: string };

export function ReviewExample() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  return (
    <>
      <Button
        disabled={pending}
        onClick={async () => {
          setPending(true);
          try {
            const result = await fetch('/api/test/seed?review=1&recovery=1', {
              method: 'POST',
            });
            if (!result.ok) throw new Error();
            location.reload();
          } catch {
            setError('Could not load the sample. Refresh and try again.');
            setPending(false);
          }
        }}
      >
        {pending ? 'Loading…' : 'Load sample project'}
      </Button>
      <span role="status">{error}</span>
    </>
  );
}

export function RefreshFeed() {
  const router = useRouter();
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh();
    };
    const timer = setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [router]);
  return (
    <Button size="sm" variant="secondary" onClick={() => router.refresh()}>
      Refresh
    </Button>
  );
}

async function render<T>(input: object): Promise<T> {
  const response = await fetch('/api/review', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error?.message ?? 'Preview unavailable.');
  return data;
}

// A page can contain many deliveries. Queue captures so that opening Home
// does not launch a browser per card simultaneously.
let tail = Promise.resolve();
function schedule(
  delivery: Delivery,
  set: (capture: Capture) => void,
  fail: (message: string) => void,
) {
  let cancelled = false;
  tail = tail.then(async () => {
    if (cancelled) return;
    try {
      const capture = await render<Capture>(delivery);
      if (!cancelled) set(capture);
    } catch (error) {
      if (!cancelled) fail((error as Error).message);
    }
  });
  return () => {
    cancelled = true;
  };
}
function screenshot(image: string, view: Viewport, title: string) {
  return (
    <Image
      unoptimized
      alt={title + ' · ' + view}
      width={view === 'mobile' ? 390 : 1280}
      height={view === 'mobile' ? 844 : 800}
      src={'data:image/jpeg;base64,' + image}
    />
  );
}
export function ReviewImages({
  current,
  previous,
}: {
  current: Delivery;
  previous?: Delivery | undefined;
}) {
  const [view, setView] = useState<Viewport>('desktop');
  const [capture, setCapture] = useState<Capture>();
  const [before, setBefore] = useState<Capture>();
  const [problem, setProblem] = useState('');
  const [compare, setCompare] = useState(false);
  const [testing, setTesting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actions, setActions] = useState<Action[]>([]);
  const [screen, setScreen] = useState<{ image: string; labels: string }>();
  const [retry, setRetry] = useState(0);
  const { runId, sha } = current;
  const base = previous?.runId,
    baseSha = previous?.sha;
  useEffect(
    () => schedule({ runId, sha }, setCapture, setProblem),
    [runId, sha, retry],
  );
  useEffect(() => {
    if (compare && base && baseSha && !before)
      return schedule({ runId: base, sha: baseSha }, setBefore, setProblem);
    return undefined;
  }, [base, baseSha, compare, before, retry]);
  function reset() {
    setActions([]);
    setScreen(undefined);
    setProblem('');
  }
  async function act(action: Action) {
    if (busy || actions.length >= 20) return;
    const next = [...actions, action];
    setBusy(true);
    setProblem('');
    try {
      setScreen(
        await render<{ image: string; labels: string }>({
          ...current,
          viewport: view,
          actions: next,
        }),
      );
      setActions(next);
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {capture ? (
        <>
          <div className="review-tools">
            <div role="group" aria-label="Screen size">
              {(['desktop', 'mobile'] as const).map((v) => (
                <Button
                  size="sm"
                  variant="quiet"
                  key={v}
                  disabled={busy}
                  aria-pressed={v === view}
                  onClick={() => {
                    reset();
                    setView(v);
                  }}
                >
                  {v === 'desktop' ? 'Desktop' : 'Mobile'}
                </Button>
              ))}
            </div>
            {previous && (
              <Button
                size="sm"
                disabled={busy}
                variant="secondary"
                aria-pressed={compare}
                onClick={() => {
                  reset();
                  setTesting(false);
                  setCompare(!compare);
                }}
              >
                {compare ? 'Close comparison' : 'Compare revisions'}
              </Button>
            )}
            <Button
              size="sm"
              disabled={busy}
              variant={testing ? 'secondary' : 'primary'}
              onClick={() => {
                reset();
                setCompare(false);
                setTesting(!testing);
              }}
            >
              {testing ? 'End test' : 'Test this flow'}
            </Button>
          </div>
          <div
            className={'review-frames ' + view + (compare ? ' compare' : '')}
          >
            {compare && previous && (
              <figure>
                <figcaption>
                  Before ·{' '}
                  <a href={'/runs/' + previous.runId}>
                    {previous.sha.slice(0, 8)}
                  </a>
                </figcaption>
                {before
                  ? screenshot(before[view], view, 'Previous revision')
                  : !problem && 'Loading previous revision…'}
              </figure>
            )}
            <figure>
              {compare && <figcaption>After · {sha.slice(0, 8)}</figcaption>}
              {testing ? (
                <button
                  type="button"
                  className="test-screen"
                  aria-label="Click inside the isolated preview"
                  disabled={busy || actions.length >= 20}
                  onClick={(e) => {
                    const box = e.currentTarget.getBoundingClientRect();
                    void act({
                      x: (e.clientX - box.left) / box.width,
                      y: (e.clientY - box.top) / box.height,
                    });
                  }}
                >
                  {screenshot(
                    screen?.image ?? capture[view],
                    view,
                    'Test surface',
                  )}
                </button>
              ) : (
                screenshot(capture[view], view, 'Delivered revision')
              )}
            </figure>
          </div>
          {testing && (
            <div className="test-tools">
              <p>
                Click the preview or use the controls below. Each step replays
                offline from the beginning. Use sample data only.
              </p>
              <div className="review-tools">
                {['Tab', 'Enter', 'Space', 'Backspace', 'Escape'].map((key) => (
                  <Button
                    key={key}
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void act({ key })}
                  >
                    {key}
                  </Button>
                ))}
                {[-420, 420].map((scroll) => (
                  <Button
                    key={scroll}
                    size="sm"
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void act({ scroll })}
                  >
                    {scroll > 0 ? 'Scroll down' : 'Scroll up'}
                  </Button>
                ))}
                <Button
                  size="sm"
                  variant="quiet"
                  disabled={busy}
                  onClick={reset}
                >
                  Reset test
                </Button>
              </div>
              <form
                className="review-tools"
                onSubmit={(e) => {
                  e.preventDefault();
                  const text = String(
                    new FormData(e.currentTarget).get('sample'),
                  );
                  e.currentTarget.reset();
                  void act({ text });
                }}
              >
                <input
                  name="sample"
                  required
                  maxLength={120}
                  aria-label="Sample text"
                  placeholder="Sample text"
                />
                <Button
                  disabled={busy}
                  variant="secondary"
                  size="sm"
                  type="submit"
                >
                  Type in focused field
                </Button>
              </form>
              <small role="status">
                {busy
                  ? 'Replaying…'
                  : actions.length === 20
                    ? 'Step limit reached. Reset to continue.'
                    : (screen?.labels ?? 'Ready for input')}
              </small>
            </div>
          )}
        </>
      ) : (
        !problem && <p role="status">Loading the delivered page…</p>
      )}
      {problem && (
        <p role="status">
          {problem}{' '}
          <Button
            variant="quiet"
            size="sm"
            onClick={() => {
              setProblem('');
              setRetry(retry + 1);
            }}
          >
            Retry
          </Button>
        </p>
      )}
    </>
  );
}

export function DeliveryReview({
  current,
  previous,
  visual,
}: {
  current: Delivery;
  previous?: Delivery | undefined;
  visual: boolean;
}) {
  const [link, setLink] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const key = useRef('');
  return (
    <>
      {visual && <ReviewImages current={current} previous={previous} />}
      {link ? (
        <a className="feedback-link" href={link}>
          Review paused feedback task →
        </a>
      ) : (
        <details className="owner-panel">
          <summary>Request a change</summary>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (pending) return;
              setPending(true);
              try {
                key.current ||= crypto.randomUUID();
                const result = await supervise({
                  action: 'feedback',
                  ...current,
                  key: key.current,
                  text: new FormData(e.currentTarget).get('text'),
                });
                setLink(
                  '/projects/' +
                    encodeURIComponent(result.projectId) +
                    '#' +
                    encodeURIComponent(result.queueId),
                );
              } catch (error) {
                setMessage((error as Error).message);
              } finally {
                setPending(false);
              }
            }}
          >
            <label>
              What should change?
              <textarea name="text" required maxLength={2000} rows={3} />
            </label>
            <p>
              This creates a paused task based on {current.sha.slice(0, 8)}.
              Review it before starting work.
            </p>
            <Button type="submit" disabled={pending}>
              Create feedback task
            </Button>
            <span role="status">{message}</span>
          </form>
        </details>
      )}
    </>
  );
}
