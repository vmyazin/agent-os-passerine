'use client';

import { useEffect, useState } from 'react';

import {
  ConfigurationEditor,
  type AppliedConfiguration,
} from './configuration-editor';
import { publishProjectCount } from './project-count-signal';
import { renderSetupConfig } from './setup-template-render';
import { LocalSetup } from './local-setup';
import { Button } from './button';

interface ReadinessItem {
  readonly key: string;
  readonly label: string;
  readonly ready: boolean;
  readonly hint: string;
}

interface ReadinessGroup {
  readonly id: string;
  readonly title: string;
  readonly ready: boolean;
  readonly items: readonly ReadinessItem[];
}

interface Readiness {
  readonly ready: boolean;
  readonly readyForGitHub: boolean;
  readonly readyForLocal: boolean;
  readonly repositories?: readonly string[];
  readonly groups: readonly ReadinessGroup[];
}

type ProjectMode = 'github' | 'local';

interface LocalRepositoryResult {
  readonly localPath: string;
  readonly headSha: string;
}

interface RepositoryHead {
  readonly repository: string;
  readonly branch: string;
  readonly repositorySha: string;
}

function templateForMode(mode: ProjectMode): string {
  return renderSetupConfig(mode, { name: 'my-project' });
}

async function readError(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      error?: { message?: string };
    };
    return body.error?.message ?? `request failed (${response.status})`;
  } catch {
    return `request failed (${response.status})`;
  }
}

function StepHeading({
  step,
  title,
  done,
}: {
  readonly step: number;
  readonly title: string;
  readonly done: boolean;
}) {
  return (
    <h2>
      {done ? '✓ ' : ''}Step {step} — {title}
    </h2>
  );
}

export function SetupWizard({
  projectId = '',
  advanced = false,
  localPickerAvailable = false,
}: {
  readonly projectId?: string;
  readonly advanced?: boolean;
  readonly localPickerAvailable?: boolean;
}) {
  return advanced ? (
    <AdvancedSetup />
  ) : (
    <LocalSetup
      projectId={projectId}
      localPickerAvailable={localPickerAvailable}
    />
  );
}

function AdvancedSetup() {
  const [readiness, setReadiness] = useState<Readiness | undefined>();
  const [readinessError, setReadinessError] = useState('');
  const [editorBusy, setEditorBusy] = useState(false);
  const [mode, setMode] = useState<ProjectMode>('github');
  const [yaml, setYaml] = useState(templateForMode('github'));
  const [localName, setLocalName] = useState('');
  const [creatingLocalRepository, setCreatingLocalRepository] = useState(false);
  const [localRepositoryError, setLocalRepositoryError] = useState('');
  const [localRepositoryResult, setLocalRepositoryResult] = useState<
    LocalRepositoryResult | undefined
  >();
  const [applied, setApplied] = useState<AppliedConfiguration | undefined>();
  const [head, setHead] = useState<RepositoryHead | undefined>();
  const [headError, setHeadError] = useState('');
  const [fetchingHead, setFetchingHead] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState('');
  const [runId, setRunId] = useState('');
  const loadProjects = async () => {
    try {
      const response = await fetch('/api/projects');
      if (!response.ok) return;
      const loaded = (await response.json()) as readonly unknown[];

      // Applying a configuration can create a project; tell the rail so its
      // badge stops disagreeing with the new project count.
      publishProjectCount(loaded.length);
    } catch {
      // The project badge is informational, never block setup.
    }
  };

  const loadReadiness = async () => {
    setReadinessError('');
    try {
      const response = await fetch('/api/setup/readiness');
      if (!response.ok) throw new Error(await readError(response));
      setReadiness((await response.json()) as Readiness);
    } catch (error) {
      setReadinessError(
        error instanceof Error ? error.message : 'readiness check failed',
      );
    }
  };

  useEffect(() => {
    void loadReadiness();
    void loadProjects();
  }, []);

  const selectMode = (nextMode: ProjectMode) => {
    if (nextMode === mode) return;
    setYaml((current) =>
      current === templateForMode(mode) ? templateForMode(nextMode) : current,
    );
    setMode(nextMode);
  };

  const createRepository = async (
    body: { name: string } | { namePrefix: string },
  ) => {
    if (creatingLocalRepository) return;
    setCreatingLocalRepository(true);
    setLocalRepositoryError('');
    try {
      const response = await fetch('/api/setup/local-repository', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error(await readError(response));
      const result = (await response.json()) as {
        name: string;
        localPath: string;
        branch: string;
        headSha: string;
      };
      setLocalRepositoryResult({
        localPath: result.localPath,
        headSha: result.headSha,
      });
      setYaml(
        renderSetupConfig('local', {
          name: result.name,
          localPath: result.localPath,
        }),
      );
      return result;
    } catch (error) {
      setLocalRepositoryError(
        error instanceof Error
          ? error.message
          : 'local repository creation failed',
      );
      return undefined;
    } finally {
      setCreatingLocalRepository(false);
    }
  };

  const createLocalRepository = () => createRepository({ name: localName });

  const TEST_PROJECTS = [
    {
      key: 'todo',
      label: 'Todo app',
      namePrefix: 'todo-app',
      title: 'Add todo store module',
      description:
        'Add src/todo-store.mjs exporting createTodoStore() with add(text) returning the new todo {id, text, done}, complete(id) marking it done, and list() returning a deep defensive copy: neither the returned array nor the todo objects inside it (nor the object returned by add) may share identity with internal state, so mutating any of them must not change the store. Ids increment from 1; completing an unknown id throws. Keep it in-memory, ESM, and dependency-free. Add test/todo-store.test.mjs with node:test covering add, complete, list, the unknown-id error, and mutation tests proving that changing a returned todo object or the returned array does not alter the store.',
    },
    {
      key: 'dashboard',
      label: 'Marketing dashboard',
      namePrefix: 'dashboard',
      title: 'Add campaign metrics module',
      description:
        'Add src/metrics.mjs exporting summarizeCampaigns(events) where events is an array of {campaign, impressions, clicks, conversions, costCents}. Return {campaigns, totals}: per-campaign and total ctr (clicks/impressions), conversionRate (conversions/clicks), and cpaCents (costCents/conversions), each rounded to 4 decimals and 0 when the denominator is 0. Aggregate multiple events for the same campaign. ESM, dependency-free. Add test/metrics.test.mjs with node:test covering aggregation, the zero-denominator guards, and totals, matching the existing test style.',
    },
    {
      key: 'snake',
      label: 'Snake game',
      namePrefix: 'snake',
      title: 'Add snake game core',
      description:
        'Add src/snake.mjs exporting createGame({width, height, rng}) with state() returning {snake, food, score, alive, direction}, turn(direction) ignoring 180-degree reversals, and tick() advancing one step: the snake moves, grows and scores when eating food, and dies on wall or self collision. Place food with the injectable rng so tests are deterministic. ESM, dependency-free. Add test/snake.test.mjs with node:test covering movement, reversal rejection, eating and growth, and both collision deaths, matching the existing test style.',
    },
  ] as const;

  const fillTestProject = async (project: (typeof TEST_PROJECTS)[number]) => {
    const created = await createRepository({ namePrefix: project.namePrefix });
    if (created === undefined) return;
    setTitle(project.title);
    setDescription(project.description);
  };

  const fetchHead = async () => {
    if (fetchingHead) return;
    setFetchingHead(true);
    setHeadError('');
    try {
      const response = await fetch(
        applied === undefined
          ? '/api/setup/repository-head'
          : `/api/setup/repository-head?projectId=${encodeURIComponent(applied.projectId)}`,
      );
      if (!response.ok) throw new Error(await readError(response));
      setHead((await response.json()) as RepositoryHead);
    } catch (error) {
      setHeadError(
        error instanceof Error ? error.message : 'head resolution failed',
      );
    } finally {
      setFetchingHead(false);
    }
  };

  const startRun = async () => {
    if (starting || applied === undefined || head === undefined) return;
    setStarting(true);
    setStartError('');
    try {
      const response = await fetch('/api/features', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify({
          projectId: applied.projectId,
          title,
          description,
          repositorySha: head.repositorySha,
          configDigest: applied.provenance.configDigest,
          modelDigest: applied.provenance.modelDigest,
          promptDigest: applied.provenance.promptDigest,
          environmentDigest: applied.provenance.environmentDigest,
          policyDigest: applied.provenance.policyDigest,
        }),
      });
      if (!response.ok) throw new Error(await readError(response));
      const run = (await response.json()) as { id: string };
      setRunId(run.id);
    } catch (error) {
      setStartError(
        error instanceof Error ? error.message : 'run start failed',
      );
    } finally {
      setStarting(false);
    }
  };

  const modeReady =
    readiness !== undefined &&
    (mode === 'github' ? readiness.readyForGitHub : readiness.readyForLocal);
  const localNotReady =
    mode === 'local' && readiness !== undefined && !readiness.readyForLocal;

  return (
    <div className="page-stack advanced-setup">
      <section className="page-heading" aria-labelledby="setup-title">
        <p className="eyebrow">Advanced setup</p>
        <h1 id="setup-title">Project configuration</h1>
        <a href="/setup">Local project setup</a>
        <p>
          Four steps from an empty workspace to a running feature workflow.
          Approvals stay in the inbox; merging stays with you.
        </p>
      </section>

      <section aria-labelledby="setup-step-1">
        <StepHeading step={1} title="Environment readiness" done={modeReady} />
        {readiness === undefined && readinessError === '' ? (
          <p>Checking the environment…</p>
        ) : null}
        {readinessError !== '' ? (
          <p role="alert">
            {readinessError}{' '}
            <Button variant="secondary" onClick={() => void loadReadiness()}>
              Retry
            </Button>
          </p>
        ) : null}
        {readiness !== undefined ? (
          <>
            <p>
              {modeReady
                ? 'Every subsystem is configured.'
                : 'Set the missing variables in .env.local, restart the control plane, then check again.'}
              {readiness.repositories !== undefined &&
              readiness.repositories.length > 0
                ? ` Bound repositories: ${readiness.repositories.join(', ')}.`
                : ''}
            </p>
            <ul>
              {readiness.groups.map((group) => {
                const notRequiredForMode =
                  (mode === 'github' && group.id === 'local') ||
                  (mode === 'local' && group.id === 'github');
                return (
                  <li key={group.id}>
                    <strong>
                      {group.ready ? '✓' : '✗'} {group.title}
                      {!group.ready && notRequiredForMode
                        ? ' — not required for this project type'
                        : ''}
                    </strong>
                    {group.ready ? null : (
                      <ul>
                        {group.items
                          .filter((item) => !item.ready)
                          .map((item) => (
                            <li key={item.key}>
                              <code>{item.key}</code> — {item.hint}
                            </li>
                          ))}
                      </ul>
                    )}
                  </li>
                );
              })}
            </ul>
            {readiness.groups.some(
              (group) => group.id === 'dispatch' && group.ready,
            ) ? (
              <p className="notice">
                Workflow dispatch is configured, but these variables only
                enqueue work. Runs stay <strong>Pending</strong> until a
                Trigger.dev worker is connected: locally run{' '}
                <code>npx trigger.dev@latest dev</code> in a second terminal,
                and deploy one with <code>pnpm trigger:deploy</code>. Nothing on
                this page can detect that worker, so a fully green check above
                does not by itself mean a run will execute.
              </p>
            ) : null}
            <Button variant="secondary" onClick={() => void loadReadiness()}>
              Check again
            </Button>
          </>
        ) : null}
      </section>

      <section aria-labelledby="setup-step-2">
        <StepHeading
          step={2}
          title="Apply configuration"
          done={applied !== undefined}
        />
        <p>
          For an existing repository, open <a href="/projects">Projects</a> and
          choose Project settings.
        </p>
        {!applied && (
          <>
            <div className="button-row" role="group" aria-label="Project type">
              <Button
                disabled={editorBusy || creatingLocalRepository}
                aria-pressed={mode === 'github'}
                variant={mode === 'github' ? 'primary' : 'secondary'}
                onClick={() => selectMode('github')}
              >
                GitHub project
              </Button>
              <Button
                disabled={editorBusy || creatingLocalRepository}
                aria-pressed={mode === 'local'}
                variant={mode === 'local' ? 'primary' : 'secondary'}
                onClick={() => selectMode('local')}
              >
                Local experiment
              </Button>
            </div>
            <p>
              Edit the template: set the project name,{' '}
              {mode === 'local'
                ? 'the local repository path'
                : 'the repository URL'}
              , and the default branch. The agents, environments, prompts, and
              policies below are a working baseline.
            </p>
            {mode === 'local' ? (
              <div>
                <label>
                  Local repository name
                  <input
                    onChange={(event) => setLocalName(event.target.value)}
                    pattern="[a-z0-9][a-z0-9-]{0,63}"
                    type="text"
                    value={localName}
                  />
                </label>
                <p>
                  <small>Lowercase letters, digits, and hyphens.</small>
                </p>
                <div className="button-row">
                  <Button
                    variant="secondary"
                    disabled={
                      editorBusy ||
                      creatingLocalRepository ||
                      localName.trim() === '' ||
                      localNotReady
                    }
                    onClick={() => void createLocalRepository()}
                  >
                    {creatingLocalRepository
                      ? 'Creating…'
                      : 'Create local repository'}
                  </Button>
                  {TEST_PROJECTS.map((project) => (
                    <Button
                      variant="secondary"
                      disabled={
                        editorBusy || creatingLocalRepository || localNotReady
                      }
                      key={project.key}
                      onClick={() => void fillTestProject(project)}
                    >
                      {creatingLocalRepository
                        ? 'Creating…'
                        : `Fill: ${project.label}`}
                    </Button>
                  ))}
                </div>
                <p>
                  <small>
                    Each Fill button creates the next numbered repository for
                    that project type (todo-app-01, dashboard-01, snake-01, …)
                    and pre-fills the configuration and a small dependency-free
                    first feature; you still apply, resolve the head, and start
                    the run. Later runs grow the same project one feature at a
                    time.
                  </small>
                </p>
                {localNotReady ? (
                  <p>
                    <small>
                      Set AGENTOS_LOCAL_WORKSPACES_ROOT to enable local
                      experiments.
                    </small>
                  </p>
                ) : null}
                {localRepositoryError !== '' ? (
                  <p role="alert">{localRepositoryError}</p>
                ) : null}
                {localRepositoryResult !== undefined ? (
                  <p>
                    Created <code>{localRepositoryResult.localPath}</code> at{' '}
                    <code>{localRepositoryResult.headSha.slice(0, 12)}…</code>
                  </p>
                ) : null}
              </div>
            ) : null}
            <ConfigurationEditor
              key={mode}
              yaml={yaml}
              projectId={null}
              onChange={setYaml}
              onBusyChange={setEditorBusy}
              disabled={!modeReady || creatingLocalRepository}
              onApplied={(result) => {
                setApplied(result);
                setHead(undefined);
                setRunId('');
                setYaml('');
                void loadProjects();
              }}
            />
            {readiness && !modeReady && <p>Complete step 1 before applying.</p>}
          </>
        )}
        {applied && (
          <p>
            Saved revision {applied.revision}.{' '}
            <a
              href={
                '/projects/' +
                encodeURIComponent(applied.projectId) +
                '/settings'
              }
            >
              Project settings
            </a>
          </p>
        )}
      </section>

      <section aria-labelledby="setup-step-3">
        <StepHeading
          step={3}
          title="Repository head"
          done={head !== undefined}
        />
        <p>
          The run pins the exact commit it builds on — this works the same way
          for GitHub and local projects. Refresh after every merge so the base
          matches the repository.
        </p>
        <div className="button-row">
          <Button
            variant="secondary"
            disabled={fetchingHead || applied === undefined}
            onClick={() => void fetchHead()}
          >
            {fetchingHead ? 'Resolving…' : 'Resolve current head'}
          </Button>
        </div>
        {applied === undefined ? <p>Complete step 2 first.</p> : null}
        {headError !== '' ? <p role="alert">{headError}</p> : null}
        {head !== undefined ? (
          <p>
            {head.repository} @ {head.branch}:{' '}
            <code>{head.repositorySha.slice(0, 12)}…</code>
          </p>
        ) : null}
      </section>

      <section aria-labelledby="setup-step-4">
        <StepHeading step={4} title="Start the first run" done={runId !== ''} />
        <p>
          Describe one feature with testable requirements. Review the
          specification in the inbox before work begins.
        </p>
        <label>
          Title
          <input
            maxLength={200}
            onChange={(event) => setTitle(event.target.value)}
            type="text"
            value={title}
          />
        </label>
        <label>
          Description
          <textarea
            maxLength={10_000}
            onChange={(event) => setDescription(event.target.value)}
            rows={5}
            value={description}
          />
        </label>
        <div className="button-row">
          <Button
            disabled={
              starting ||
              applied === undefined ||
              head === undefined ||
              title.trim() === '' ||
              description.trim() === ''
            }
            onClick={() => void startRun()}
          >
            {starting ? 'Starting…' : 'Start feature run'}
          </Button>
        </div>
        {startError !== '' ? <p role="alert">{startError}</p> : null}
        {runId !== '' ? (
          <p>
            Run started: <a href={`/runs/${runId}`}>{runId}</a>. Review the
            specification in the <a href="/inbox">inbox</a> when it appears.
            {mode === 'local' ? (
              <>
                {' '}
                When it succeeds, the result is a local branch — inspect it with{' '}
                <code>git log agentos/{runId}-…</code> in your repository.
              </>
            ) : null}
          </p>
        ) : null}
      </section>
    </div>
  );
}
