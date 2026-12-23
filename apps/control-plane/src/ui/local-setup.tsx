'use client';

import { useEffect, useRef, useState } from 'react';

import type { LocalSetupReview } from '../application/local-setup';
import { Button, ButtonLink } from './button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from './dialog';
import { useClientReady } from './use-client-ready';
import { ImportProjectDialog } from './import-project-dialog';
import {
  CirclePlusIcon,
  FolderGit2Icon,
  CheckIcon,
  ChevronRightIcon,
  GitCommitHorizontalIcon,
} from './icons';

/** Suggests only a test this server would accept. */
export function missingTest(permitted: LocalSetupReview['permittedCommands']) {
  if (!permitted.length)
    return 'This server permits no supported test command. Set AGENTOS_TRUSTED_TEST_COMMANDS_JSON in the server environment, restart the server, then inspect again.';
  const fixes = [
    ...(permitted.includes('node --test')
      ? ['a Node.js test such as test/smoke.test.mjs']
      : []),
    ...(permitted.some((command) => command !== 'node --test')
      ? ['a test script in package.json']
      : []),
  ];
  return `No permitted test found. This server allows ${permitted.join(', ')}. Commit ${fixes.join(' or ')}, then inspect again.`;
}

export async function postSetup<T>(path: string, input: unknown): Promise<T> {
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

function ProjectPicker({
  localPickerAvailable,
}: {
  readonly localPickerAvailable: boolean;
}) {
  const ready = useClientReady();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [createdPath, setCreatedPath] = useState('');
  async function create() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      // If registration fails, retry it without creating the directory twice.
      const localPath =
        createdPath ||
        (
          await postSetup<{ localPath: string }>(
            '/api/setup/local-repository',
            {
              name,
            },
          )
        ).localPath;
      setCreatedPath(localPath);
      const { project } = await postSetup<{ project: { id: string } }>(
        '/api/projects/import',
        { kind: 'local', localPath },
      );
      location.assign('/setup?projectId=' + encodeURIComponent(project.id));
    } catch (error) {
      setError(
        error instanceof Error
          ? error.message
          : 'Could not create this project.',
      );
      setBusy(false);
    }
  }
  return (
    <section className="project-picker">
      <h1>Add project</h1>
      <Dialog>
        <DialogTrigger asChild>
          <Button
            className="project-choice"
            disabled={!ready}
            aria-label="Start from scratch"
            aria-describedby="create-hint"
          >
            <CirclePlusIcon />
            <span>
              <strong>Start from scratch</strong>
              <span id="create-hint">
                Create a new project, then describe what you want to build.
              </span>
            </span>
            <ChevronRightIcon />
          </Button>
        </DialogTrigger>
        <DialogContent>
          <div className="dialog-heading">
            <div>
              <DialogTitle>Start from scratch</DialogTitle>
              <DialogDescription>
                Create a local Git repository with a Node.js smoke test. You’ll
                review access before running it.
              </DialogDescription>
            </div>
            <DialogClose
              aria-label="Close new project dialog"
              className="dialog-close"
            >
              ×
            </DialogClose>
          </div>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void create();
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
                aria-describedby="name-format"
                onChange={(event) => {
                  setName(event.target.value);
                  setCreatedPath('');
                  setError('');
                }}
                placeholder="my-project"
              />
            </label>
            <span id="name-format" className="settings-preview">
              Use lowercase letters, numbers and hyphens. Start with a letter or
              number.
            </span>
            {error && <p role="alert">{error}</p>}
            <Button disabled={busy || !name.trim()} type="submit">
              {busy ? 'Creating project…' : 'Create project'}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
      <ImportProjectDialog
        localPickerAvailable={localPickerAvailable}
        trigger={
          <Button
            className="project-choice"
            disabled={!ready}
            aria-label="Import existing project"
            aria-describedby="import-hint"
          >
            <FolderGit2Icon />
            <span>
              <strong>Import existing project</strong>
              <span id="import-hint">
                Connect a local Git folder or a GitHub repository.
              </span>
            </span>
            <ChevronRightIcon />
          </Button>
        }
      />
      <ButtonLink variant="quiet" href="/setup?advanced=1">
        Advanced setup
      </ButtonLink>
    </section>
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
          ? 'You can generate proposals here. Building requires a local worker and durable storage. Restarting the preview clears saved plans.'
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
      const result = await postSetup<Readiness>('/api/setup/local-project', {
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
          <p role="alert">{missingTest(review.permittedCommands)}</p>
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
            The global model in{' '}
            <a href="/settings#run-model-settings">Settings</a> overrides
            project choices.
          </p>
        ) : null}
        {!available ? (
          <p role="alert">
            No agent available. Sign in to a supported client or configure an
            API key in <a href="/settings#connections">Settings</a>, then
            reload.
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

export function LocalSetup({
  projectId,
  localPickerAvailable,
}: {
  readonly projectId: string;
  readonly localPickerAvailable: boolean;
}) {
  if (!projectId)
    return <ProjectPicker localPickerAvailable={localPickerAvailable} />;
  return <ProjectReview projectId={projectId} />;
}

function ProjectReview({ projectId }: { readonly projectId: string }) {
  const [review, setReview] = useState<LocalSetupReview>();
  const [result, setResult] = useState<SetupResult>();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (result) heading.current?.focus();
  }, [result]);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    void postSetup<LocalSetupReview>('/api/setup/local-project', {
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
            <h1>Review project access</h1>
            <p>
              <a
                href={
                  '/projects/' + encodeURIComponent(projectId) + '?plan=1#alpha'
                }
              >
                Plan from a brief
              </a>{' '}
              without granting execution access or running tests.
            </p>
          </section>
          {review ? (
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
        <ButtonLink variant="quiet" href="/setup">
          Choose another project
        </ButtonLink>
        <ButtonLink
          variant="quiet"
          href={
            '/projects/' +
            encodeURIComponent(projectId) +
            '/settings?edit=1#advanced'
          }
        >
          Advanced setup
        </ButtonLink>
      </div>
    </div>
  );
}
