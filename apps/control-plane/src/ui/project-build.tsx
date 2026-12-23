'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { AlphaRecord } from '@agentos/core';
import type { LocalSetupReview } from '../application/local-setup';
import type { RunModelOption } from '../application/control-plane-service';
import type { PlanningOptions } from '../application/alpha-agent';
import { Button } from './button';
import { postSetup } from './local-setup';
import { SubscriptionConnections } from './subscription-connections';
import { downloadProposal } from './proposal-document';

export type BuildOptions = {
  configured: boolean;
  localSetup: boolean;
  canConfirmCredits: boolean;
  selectedId: string;
  subscriptions: readonly RunModelOption[];
  memoryRevision: number;
  missing: string[];
};

export function RestorePlan({
  restore,
}: {
  restore: (proposal: unknown) => void;
}) {
  const [error, setError] = useState('');
  return (
    <details>
      <summary>Restore a saved plan</summary>
      <p>
        Choose an exported JSON plan you trust. You’ll review the brief,
        decisions and tasks before granting access.
      </p>
      <input
        type="file"
        accept=".json,application/json"
        aria-label="Saved plan file"
        onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (!file) return;
          setError('');
          try {
            if (file.size > 1024 * 1024) throw new Error();
            restore(JSON.parse(await file.text()));
          } catch {
            setError('Choose a valid plan file under 1 MB.');
          }
        }}
      />
      {error && <p role="alert">{error}</p>}
    </details>
  );
}

function WorkspaceAccess({
  projectId,
  model,
  prepare,
}: {
  projectId: string;
  model: RunModelOption;
  prepare: () => void;
}) {
  const [review, setReview] = useState<LocalSetupReview>();
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [command, setCommand] = useState('');
  const [pending, setPending] = useState(false);
  useEffect(() => {
    let live = true;
    void postSetup<LocalSetupReview>('/api/setup/local-project', {
      action: 'inspect',
      projectId,
    }).then(
      (value) => {
        if (!live) return;
        setReview(value);
        setCommand(value.commands[0] ?? '');
      },
      (e) => {
        if (live) setError(e.message);
      },
    );
    return () => {
      live = false;
    };
  }, [projectId, attempt]);
  async function configure() {
    if (!review || !command || pending) return;
    setPending(true);
    setError('');
    const { localPath, defaultBranch, revision, defaultSubscriptionLimits } =
      review;
    try {
      await postSetup('/api/setup/local-project', {
        action: 'configure',
        projectId,
        localPath,
        defaultBranch,
        revision,
        command,
        modelId: model.id,
        subscription: defaultSubscriptionLimits,
        allowExecution: true,
      });
      prepare();
    } catch (e) {
      setError(
        e instanceof Error ? e.message : 'Could not check this project.',
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <>
      {review && (
        <>
          <p>
            <code>{review.localPath}</code> · {review.defaultBranch} ·{' '}
            <code>{review.revision.slice(0, 10)}</code>
          </p>
          {review.commands.length > 1 && (
            <label>
              Test command
              <select
                disabled={pending}
                value={command}
                onChange={(event) => setCommand(event.target.value)}
              >
                {review.commands.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
          )}
          {command ? (
            <>
              <p>
                Allow AgentOS to run <code>{command}</code> on the committed
                files in a sandbox and save local execution settings for{' '}
                {model.label}. You’ll approve the build separately.
              </p>
              <small>
                {review.defaultSubscriptionLimits.tasksPerDay} tasks/day ·{' '}
                {review.defaultSubscriptionLimits.minutesPerAttempt} min per
                attempt · No paid fallback
              </small>
              <div>
                <Button disabled={pending} onClick={() => void configure()}>
                  {pending
                    ? 'Checking the project…'
                    : 'Allow access and run checks'}
                </Button>
              </div>
            </>
          ) : (
            <p role="alert">
              No permitted test found. Commit a Node test or add a supported
              test script, then check again.
            </p>
          )}
        </>
      )}
      {!review && !error && <p role="status">Inspecting the local project…</p>}
      {error && <p role="alert">{error} Your plan is saved.</p>}
      {(error || (review && !command)) && (
        <div>
          <Button
            variant="secondary"
            onClick={() => {
              setReview(undefined);
              setError('');
              setAttempt(attempt + 1);
            }}
          >
            Inspect again
          </Button>
        </div>
      )}
    </>
  );
}

export function ProjectBuild({
  build,
  record,
  planning,
  prepare,
}: {
  build: BuildOptions;
  record: AlphaRecord;
  planning: PlanningOptions;
  prepare: (modelId: string) => void;
}) {
  const router = useRouter();
  const [choice, setChoice] = useState(
    record.source?.modelId ?? record.plannerModelId ?? '',
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const fixed = !planning.choose ? planning.agents[0] : undefined;
  const model = build.subscriptions.find(
    (m) => m.id === (fixed?.request.modelId ?? choice),
  );
  async function setDefault(modelId: string) {
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const response = await fetch('/api/settings/run-model', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ modelId }),
      });
      if (!response.ok) throw new Error();
      setChoice(modelId);
      router.refresh();
    } catch {
      setError(
        'Could not update the default. Check the connection and try again.',
      );
    } finally {
      setSaving(false);
    }
  }
  if (planning.preview)
    return (
      <>
        <h3>Save this plan for a local build</h3>
        <p>
          This temporary demo can’t run builds. Save your brief, decisions and
          tasks together. In a persistent local project, choose Plan from a
          brief → Restore a saved plan. No new planning request is needed.
        </p>
        <div>
          <Button onClick={() => downloadProposal(record)}>
            Save plan for local build
          </Button>
        </div>
      </>
    );
  if (build.missing.length)
    return (
      <>
        <h3>Local builds need server setup</h3>
        <p>
          Missing settings · {build.missing.join(', ')}. Your proposal is saved.
          Check again after the server is configured.
        </p>
        <div>
          <Button onClick={() => router.refresh()}>Check again</Button>
        </div>
      </>
    );
  if (!model?.available)
    return (
      <>
        <h3>Choose a build subscription</h3>
        <p>
          Local builds use Codex or Claude Code. Your proposal stays here and no
          paid API will be used.
        </p>
        {build.selectedId || build.configured ? (
          <p>
            Setting a default changes the agent for new runs across all
            projects.
          </p>
        ) : null}
        <SubscriptionConnections
          subscriptions={build.subscriptions}
          current={build.selectedId}
          localSetup={build.localSetup}
          canConfirmCredits={build.canConfirmCredits}
          disabled={saving}
          projectChoice={planning.choose}
          onSetDefault={(id) =>
            planning.choose ? setChoice(id) : void setDefault(id)
          }
        />
        {error && <p role="alert">{error}</p>}
      </>
    );
  const different = record.plannerModelId && record.plannerModelId !== model.id;
  return (
    <>
      <h3>
        {build.configured
          ? 'Check this plan against your project'
          : 'Allow local checks'}
      </h3>
      {different && (
        <p role="status">
          The selected build agent differs from the planner. {model.label} will
          receive the plan and project snapshot only after approval.
        </p>
      )}
      {!build.configured ? (
        <WorkspaceAccess
          projectId={record.projectId}
          model={model}
          prepare={() => prepare(model.id)}
        />
      ) : fixed?.request.mode === 'project' ? (
        <>
          <p>
            Run the approved baseline and check the current branch for{' '}
            {model.label}. This keeps your plan and uses no agent requests.
          </p>
          <div>
            <Button onClick={() => prepare(model.id)}>
              Verify plan for build
            </Button>
          </div>
        </>
      ) : (
        <p role="alert">
          This configuration needs a local Git workspace, process runtime and
          trusted test command. Save the plan from Export to restore it in a
          local starter project.
        </p>
      )}
    </>
  );
}
