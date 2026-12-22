'use client';

import { useEffect, useRef, useState } from 'react';

import type { LocalSetupReview } from '../application/local-setup';
import { Button, ButtonLink } from './button';
import { CheckIcon, ChevronRightIcon, GitCommitHorizontalIcon } from './icons';

async function post<T>(path: string, input: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': crypto.randomUUID(),
    },
    body: JSON.stringify(input),
  });
  const body = await response.json();
  if (!response.ok)
    throw new Error(body.error?.message ?? 'The request failed. Try again.');
  return body as T;
}

function ProjectPicker() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [path, setPath] = useState('');
  const [name, setName] = useState('');
  async function select(create: boolean) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const localPath = create
        ? (
            await post<{ localPath: string }>('/api/setup/local-repository', {
              name,
            })
          ).localPath
        : path.trim();
      setPath(localPath);
      const { project } = await post<{ project: { id: string } }>(
        '/api/projects/import',
        { kind: 'local', localPath },
      );
      location.assign('/setup?projectId=' + encodeURIComponent(project.id));
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not open this repository.',
      );
      setBusy(false);
    }
  }
  return (
    <>
      <section className="settings-panel">
        <div className="settings-panel-copy">
          <h2>Open a repository</h2>
          <p>
            Choose the top-level directory of a local Git project. Import saves
            its location for inspection. No scripts run.
          </p>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void select(false);
          }}
        >
          <label>
            Existing Git directory
            <input
              disabled={busy}
              required
              value={path}
              onChange={(event) => setPath(event.target.value)}
              placeholder="/path/to/project"
            />
          </label>
          <div className="button-row">
            <Button disabled={busy || !path.trim()} type="submit">
              Inspect project
            </Button>
          </div>
        </form>
      </section>
      <section className="settings-panel">
        <div className="settings-panel-copy">
          <h2>Start from scratch</h2>
          <p>
            Create a Git repository with a Node.js smoke test in the local
            workspace. Use lowercase letters, numbers and hyphens.
          </p>
        </div>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void select(true);
          }}
        >
          <label>
            New project name
            <input
              disabled={busy}
              value={name}
              required
              maxLength={64}
              pattern="[a-z0-9][a-z0-9\-]{0,63}"
              onChange={(event) => setName(event.target.value)}
              placeholder="my-project"
            />
          </label>
          <div className="button-row">
            <Button
              disabled={busy || !name.trim()}
              type="submit"
              variant="secondary"
            >
              Create project
            </Button>
          </div>
        </form>
      </section>
      {busy ? <p role="status">Opening the repository…</p> : null}
      {error ? <p role="alert">{error}</p> : null}
    </>
  );
}

type Readiness = Pick<
  LocalSetupReview,
  'preview' | 'missingExecutorRequirements'
>;

function ExecutionNotice({ state }: { readonly state: Readiness }) {
  if (!state.missingExecutorRequirements.length) return null;
  return (
    <div className="settings-preview" style={{ overflowWrap: 'anywhere' }}>
      <strong>
        {state.preview ? 'Preview only' : 'Executor setup required'}
      </strong>
      <p>
        {state.preview
          ? 'This preview can run a baseline, but it cannot dispatch work. Use the neon repository with a migrated PostgreSQL database and repeat setup for durable runs.'
          : 'Set the missing worker variables and restart before starting work.'}
      </p>
      <details>
        <summary>Missing executor requirements</summary>
        <ul>
          {state.missingExecutorRequirements.map((key) => (
            <li key={key}>
              <code>{key}</code>
            </li>
          ))}
        </ul>
      </details>
    </div>
  );
}

type SetupResult = Readiness & { readonly command: string };

export function LocalSetupApproval({
  review,
  onConfigured,
}: {
  readonly review: LocalSetupReview;
  readonly onConfigured: (result: SetupResult) => void;
}) {
  const {
    agents,
    commands,
    name,
    revision,
    localPath,
    defaultBranch,
    projectId,
  } = review;
  const [modelId, setModelId] = useState(agents.selectedId ?? '');
  const [command, setCommand] = useState(commands[0] ?? '');
  const defaults = review.defaultSubscriptionLimits;
  const [tasks, setTasks] = useState(String(defaults.tasksPerDay));
  const [attempts, setAttempts] = useState(String(defaults.attemptsPerTask));
  const [minutes, setMinutes] = useState(String(defaults.minutesPerAttempt));
  const [apiMinutes, setApiMinutes] = useState('60');
  const [budget, setBudget] = useState('10');
  const [daily, setDaily] = useState('20');
  const [confirmed, setConfirmed] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const selected = agents.options.find((option) => option.id === modelId);
  const available = agents.options.some(
    (option) =>
      option.available &&
      (!agents.selectedId || option.id === agents.selectedId),
  );
  const subscription = selected?.subscriptionStatus !== undefined;
  const inRange = (v: string, max: number) =>
    Number.isInteger(Number(v)) && Number(v) >= 1 && Number(v) <= max;
  const valid =
    (subscription
      ? inRange(tasks, 100) && inRange(attempts, 5) && inRange(minutes, 60)
      : Number(budget) >= 0.01 &&
        Number(daily) >= Number(budget) &&
        inRange(apiMinutes, 60)) &&
    selected?.available &&
    command !== '';
  async function configure() {
    if (pending || !valid || !confirmed) return;
    setPending(true);
    setError('');
    try {
      const result = await post<Readiness>('/api/setup/local-project', {
        action: 'configure',
        projectId,
        localPath,
        defaultBranch,
        revision,
        modelId,
        command,
        ...(subscription
          ? {
              subscription: {
                tasksPerDay: Number(tasks),
                attemptsPerTask: Number(attempts),
                minutesPerAttempt: Number(minutes),
              },
            }
          : {
              minutesPerAttempt: Number(apiMinutes),
              workflowMicrodollars: Math.round(Number(budget) * 1000000),
              dailyMicrodollars: Math.round(Number(daily) * 1000000),
            }),
        allowExecution: true,
      });
      onConfigured({ ...result, command });
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Setup failed. Inspect the project and try again.',
      );
      setConfirmed(false);
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="settings-panel">
      <div className="settings-panel-copy" style={{ overflowWrap: 'anywhere' }}>
        <p className="eyebrow">Imported repository</p>
        <h2>{name}</h2>
        <p>
          <code>{localPath}</code>
        </p>
        <p>
          {defaultBranch} · <code>{revision}</code>
        </p>
        <p>
          {review.fileCount} files ·{' '}
          {review.stack.join(', ') || 'Unknown stack'}
        </p>
        <p>
          Instruction files ·{' '}
          {review.instructions.join(', ') || 'None detected'}
        </p>
        <p>
          Baseline ·{' '}
          {pending ? 'Running…' : error ? 'Check setup below' : review.baseline}
        </p>
        <p>
          Only committed files are included. The baseline runs in a temporary
          copy without network access or dependency installation.
        </p>
        <ExecutionNotice state={review} />
      </div>
      <form
        onChange={(event) => {
          if (
            event.target instanceof HTMLInputElement &&
            event.target.type === 'checkbox'
          )
            return;
          setConfirmed(false);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          void configure();
        }}
      >
        <label>
          Test command
          <select
            value={command}
            disabled={pending || commands.length === 0}
            onChange={(event) => setCommand(event.target.value)}
          >
            {commands.map((test) => (
              <option key={test} value={test}>
                {test}
              </option>
            ))}
          </select>
        </label>
        {!commands.length ? (
          <p role="alert">
            No compatible test found. Check the deployment allowlist and commit
            a Node.js test or an npm or pnpm test script.
          </p>
        ) : null}
        <label>
          Agent
          <select
            value={modelId}
            disabled={pending || !!agents.selectedId}
            onChange={(event) => setModelId(event.target.value)}
          >
            <option value="">Choose an agent</option>
            {agents.options.map((agent) => (
              <option
                key={agent.id}
                value={agent.id}
                disabled={!agent.available}
              >
                {agent.label}
                {agent.available ? '' : ' · unavailable'}
              </option>
            ))}
          </select>
        </label>
        {agents.selectedId ? (
          <p className="settings-preview">
            The global model in <a href="/configuration">Configuration</a>{' '}
            overrides project choices.
          </p>
        ) : null}
        {!available ? (
          <p role="alert">
            No agent available. Sign in to a supported client or configure an
            API key in <a href="/configuration">Configuration</a>, then reload.
          </p>
        ) : null}
        {selected ? (
          <p className="settings-preview">
            {subscription
              ? (selected.available ? 'Signed in. ' : 'Sign-in required. ') +
                'Remaining subscription quota is unknown. Work pauses when quota runs out. No automatic paid fallback.'
              : 'This agent uses metered API billing.'}
          </p>
        ) : null}
        {selected && !subscription && (
          <>
            <label>
              Budget per task ($)
              <input
                type="number"
                required
                min="0.01"
                step="0.01"
                disabled={pending}
                value={budget}
                onChange={(event) => setBudget(event.target.value)}
              />
            </label>
            <label>
              Daily budget ($)
              <input
                type="number"
                required
                min={budget || '0.01'}
                step="0.01"
                disabled={pending}
                value={daily}
                onChange={(event) => setDaily(event.target.value)}
              />
            </label>
          </>
        )}
        {selected && (
          <details className="owner-panel">
            <summary>Advanced limits</summary>
            {subscription && (
              <>
                <label>
                  Maximum tasks per day (UTC)
                  <input
                    type="number"
                    required
                    min="1"
                    max="100"
                    disabled={pending}
                    value={tasks}
                    onChange={(e) => setTasks(e.target.value)}
                  />
                </label>
                <label>
                  Maximum attempts per task
                  <input
                    type="number"
                    required
                    min="1"
                    max="5"
                    disabled={pending}
                    value={attempts}
                    onChange={(e) => setAttempts(e.target.value)}
                  />
                </label>
                <p className="settings-preview">
                  Limits apply to this project. A delegated plan allows one
                  attempt per task. Generating a proposal uses a separate call.
                </p>
              </>
            )}
            <label>
              Maximum execution time per attempt (minutes)
              <input
                type="number"
                required
                min="1"
                max="60"
                disabled={pending}
                value={subscription ? minutes : apiMinutes}
                onChange={(e) =>
                  (subscription ? setMinutes : setApiMinutes)(e.target.value)
                }
              />
            </label>
          </details>
        )}
        <p className="settings-preview">
          Approval lets Passerine run repository code for this baseline and save
          these settings. Starting work later sends the snapshot to the selected
          agent and can create a local branch. No task starts here.
        </p>
        <label
          style={{ gridTemplateColumns: 'auto 1fr', alignItems: 'center' }}
        >
          <input
            type="checkbox"
            style={{ width: 'auto' }}
            disabled={pending || !valid}
            checked={confirmed}
            onChange={(event) => setConfirmed(event.target.checked)}
          />
          Allow this workspace and run the selected test
        </label>
        <div className="button-row">
          <Button disabled={pending || !confirmed || !valid} type="submit">
            {pending ? 'Running baseline…' : 'Run baseline and configure'}
          </Button>
        </div>
        {error ? (
          <p role="alert">
            {error}{' '}
            <a href={'/setup?projectId=' + encodeURIComponent(projectId)}>
              Inspect again
            </a>
          </p>
        ) : null}
      </form>
    </section>
  );
}

export function LocalSetup({ projectId }: { readonly projectId: string }) {
  const [review, setReview] = useState<LocalSetupReview>();
  const [result, setResult] = useState<SetupResult>();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (result) heading.current?.focus();
  }, [result]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!projectId) return;
    let live = true;
    void post<LocalSetupReview>('/api/setup/local-project', {
      action: 'inspect',
      projectId,
    }).then(
      (result) => {
        if (live) setReview(result);
      },
      (error) => {
        if (live)
          setError(
            error instanceof Error
              ? error.message
              : 'Could not inspect this project.',
          );
      },
    );
    return () => {
      live = false;
    };
  }, [projectId]);
  return (
    <div className={result ? 'setup-complete' : 'page-stack'}>
      {result && review ? (
        <section className="setup-confirmation">
          <p className="setup-outcome">
            <CheckIcon size={20} /> Project configured
          </p>
          <h1 ref={heading} tabIndex={-1}>
            {review.name}
          </h1>
          {result.missingExecutorRequirements.length ? (
            <ExecutionNotice state={result} />
          ) : (
            <p>Open the project to start from a brief or add tasks.</p>
          )}
          <p role="status" className="setup-baseline">
            <span>
              Baseline passed with <code>{result.command}</code>
            </span>
            <span>
              <GitCommitHorizontalIcon size={18} />
              <code title={review.revision}>
                {review.revision.slice(0, 12)}
              </code>
            </span>
          </p>
          <ButtonLink block href={'/projects/' + encodeURIComponent(projectId)}>
            Open project <ChevronRightIcon size={18} />
          </ButtonLink>
        </section>
      ) : (
        <>
          <section className="page-heading">
            <p className="eyebrow">Local setup</p>
            <h1>{projectId ? 'Review project access' : 'Set up a project'}</h1>
          </section>
          {!projectId ? (
            <ProjectPicker />
          ) : review ? (
            <LocalSetupApproval review={review} onConfigured={setResult} />
          ) : error ? (
            <p role="alert">
              {error}{' '}
              <a href={'/projects/' + encodeURIComponent(projectId)}>
                Open project
              </a>
            </p>
          ) : (
            <p role="status">Inspecting the repository…</p>
          )}
        </>
      )}
      <div className="button-row">
        {projectId ? (
          <ButtonLink variant="quiet" href="/setup">
            Choose another project
          </ButtonLink>
        ) : null}
        <ButtonLink
          variant="quiet"
          href={
            '/setup?advanced=1' +
            (projectId ? '&projectId=' + encodeURIComponent(projectId) : '')
          }
        >
          Advanced setup
        </ButtonLink>
      </div>
    </div>
  );
}
