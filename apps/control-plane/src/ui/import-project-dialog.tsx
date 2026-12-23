'use client';

import { useId, useRef, useState, type ReactElement } from 'react';

import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from './dialog';
import type { briefAgents } from '../application/repository-brief';
import { RadioGroup } from './radio-group';
import { Button } from './button';

interface Inspection {
  readonly kind: 'github' | 'local';
  readonly canonicalLocation: string;
  readonly defaultBranch: string;
  readonly headSha: string;
  readonly briefAgents: ReturnType<typeof briefAgents>;
}

async function apiError(response: Response, fallback: string): Promise<string> {
  const body = (await response.json().catch(() => ({}))) as {
    readonly error?: { readonly message?: unknown };
  };
  return typeof body.error?.message === 'string'
    ? body.error.message
    : fallback;
}

export function ImportProjectDialog({
  trigger,
  triggerLabel = 'Import project',
  localPickerAvailable = false,
}: {
  readonly trigger?: ReactElement;
  readonly triggerLabel?: string;
  readonly localPickerAvailable?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'github' | 'local'>('github');
  const [location, setLocation] = useState('');
  const [inspection, setInspection] = useState<Inspection>();
  const [modelId, setModelId] = useState('');
  const agent = inspection?.briefAgents.find((a) => a.modelId === modelId);
  const [defaultBranch, setDefaultBranch] = useState('');
  const [pending, setPending] = useState<'choose' | 'inspect' | 'import'>();
  const [message, setMessage] = useState('');
  const pathInputRef = useRef<HTMLInputElement>(null);
  const locationInputId = useId();

  const changeKind = (value: string) => {
    if (value !== 'github' && value !== 'local') return;
    setKind(value);
    setInspection(undefined);
    setMessage('');
  };

  const inspect = async () => {
    if (pending !== undefined || location.trim() === '') return;
    setPending('inspect');
    setMessage('');
    setInspection(undefined);
    try {
      const response = await fetch('/api/projects/import/inspect', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          kind === 'github'
            ? { kind, repositoryUrl: location.trim() }
            : { kind, localPath: location.trim() },
        ),
      });
      if (!response.ok) {
        setMessage(
          await apiError(response, 'Could not inspect this repository.'),
        );
        return;
      }
      const result = (await response.json()) as Inspection;
      setLocation(result.canonicalLocation);
      setInspection(result);
      setModelId(
        result.briefAgents.find((a) => a.billing === 'subscription')?.modelId ??
          '',
      );
      setDefaultBranch(result.defaultBranch);
    } catch {
      setMessage('Could not inspect this repository.');
    } finally {
      setPending(undefined);
    }
  };

  const chooseDirectory = async () => {
    if (pending !== undefined) return;
    setPending('choose');
    try {
      const response = await fetch('/api/projects/import/select-directory', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      });
      if (!response.ok) {
        setMessage(
          await apiError(response, 'Could not open the macOS folder picker.'),
        );
        return;
      }
      const result = (await response.json()) as
        | { readonly status: 'selected'; readonly path?: unknown }
        | { readonly status: 'cancelled' };
      if (result.status === 'cancelled') return;
      if (typeof result.path !== 'string' || result.path === '') {
        setMessage('The macOS folder picker returned an invalid path.');
        return;
      }
      setLocation(result.path);
      setInspection(undefined);
      setMessage('');
      pathInputRef.current?.focus();
    } catch {
      setMessage('Could not open the macOS folder picker.');
    } finally {
      setPending(undefined);
    }
  };

  const importProject = async () => {
    if (pending !== undefined || inspection === undefined) return;
    setPending('import');
    setMessage('');
    try {
      const response = await fetch('/api/projects/import', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': crypto.randomUUID(),
        },
        body: JSON.stringify(
          kind === 'github'
            ? { kind, repositoryUrl: inspection.canonicalLocation }
            : {
                kind,
                localPath: inspection.canonicalLocation,
                defaultBranch: defaultBranch.trim(),
              },
        ),
      });
      if (!response.ok) {
        setMessage(
          await apiError(response, 'Could not import this repository.'),
        );
        return;
      }
      const result = (await response.json()) as {
        readonly project?: { readonly id?: unknown };
      };
      if (typeof result.project?.id !== 'string') {
        setMessage('The imported project response was incomplete.');
        return;
      }
      const id = result.project.id;
      if (agent) {
        // A project link alone must never initiate a paid request. Only this
        // tab carries the named choice, and the project consumes it once.
        try {
          sessionStorage.setItem(
            'import-brief:' + id,
            JSON.stringify({
              key: crypto.randomUUID(),
              modelId: agent.modelId,
              billing: agent.billing,
              branch: defaultBranch.trim(),
              ...(defaultBranch.trim() === inspection.defaultBranch
                ? { expectedSha: inspection.headSha }
                : {}),
              expires: Date.now() + 120000,
            }),
          );
        } catch {
          // The project still opens with manual drafting if storage is blocked.
        }
      }
      window.location.assign(
        '/projects/' + encodeURIComponent(id) + (agent ? '?plan=1#alpha' : ''),
      );
    } catch {
      setMessage('Could not import this repository.');
    } finally {
      setPending(undefined);
    }
  };

  const disabled =
    pending !== undefined || (kind === 'local' && !defaultBranch.trim());
  return (
    <Dialog onOpenChange={setOpen} open={open}>
      <DialogTrigger asChild>
        {trigger ?? <Button>{triggerLabel}</Button>}
      </DialogTrigger>
      <DialogContent aria-describedby="import-project-description">
        <div className="dialog-heading">
          <div>
            <DialogTitle>Import an existing project</DialogTitle>
            <DialogDescription id="import-project-description">
              Inspect a repository before adding it. No project scripts run.
            </DialogDescription>
          </div>
          <DialogClose
            aria-label="Close import dialog"
            className="dialog-close"
          >
            ×
          </DialogClose>
        </div>
        <RadioGroup
          disabled={pending !== undefined}
          label="Repository source"
          onValueChange={changeKind}
          options={[
            {
              value: 'github',
              label: 'GitHub repository',
              description: 'Use its canonical github.com URL.',
            },
            {
              value: 'local',
              label: 'Local repository',
              description: 'Trust one exact working-tree path.',
            },
          ]}
          value={kind}
        />
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (inspection) void importProject();
            else void inspect();
          }}
        >
          <div className="form-field">
            <label htmlFor={locationInputId}>
              {kind === 'github' ? 'Repository URL' : 'Repository path'}
            </label>
            <div
              className={
                kind === 'local' && localPickerAvailable
                  ? 'repository-path-control'
                  : undefined
              }
            >
              <input
                readOnly={pending !== undefined}
                autoComplete="off"
                id={locationInputId}
                onChange={(event) => {
                  setLocation(event.target.value);
                  setInspection(undefined);
                  setMessage('');
                }}
                placeholder={
                  kind === 'github'
                    ? 'https://github.com/owner/repository'
                    : '/absolute/path/to/repository'
                }
                ref={kind === 'local' ? pathInputRef : undefined}
                spellCheck={false}
                value={location}
              />
              {kind === 'local' && localPickerAvailable ? (
                <Button
                  variant="secondary"
                  disabled={pending !== undefined}
                  onClick={() => void chooseDirectory()}
                >
                  {pending === 'choose' ? 'Choosing…' : 'Choose folder…'}
                </Button>
              ) : null}
            </div>
          </div>
          {inspection ? (
            <>
              <div className="import-options">
                <label>
                  Default branch
                  <input
                    readOnly={kind === 'github'}
                    disabled={pending !== undefined}
                    onChange={(event) => setDefaultBranch(event.target.value)}
                    value={defaultBranch}
                  />
                </label>
                {inspection.briefAgents.length > 0 && (
                  <label>
                    Project brief
                    <select
                      disabled={pending !== undefined}
                      value={modelId}
                      onChange={(event) => setModelId(event.target.value)}
                    >
                      <option value="">Write my own</option>
                      {inspection.briefAgents.map((a) => (
                        <option value={a.modelId} key={a.modelId}>
                          {a.label}
                          {a.billing === 'metered' ? ' · Metered API' : ''}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
              </div>
              <div className="proposal-context" aria-live="polite">
                {agent ? (
                  <p>
                    {agent.label.split(' · ')[0]} will draft an editable brief
                    from excerpts of committed docs and code.{' '}
                    {agent.billing === 'metered'
                      ? 'One API request, billed by token.'
                      : 'Uses one subscription request.'}
                  </p>
                ) : (
                  !inspection.briefAgents.length && (
                    <p>
                      Connect an agent in Settings to draft a brief from this
                      repository.
                    </p>
                  )
                )}
              </div>
              <Button disabled={disabled} type="submit">
                {pending === 'import'
                  ? 'Importing…'
                  : agent
                    ? 'Import and draft brief'
                    : 'Import and open project'}
              </Button>
            </>
          ) : (
            <Button
              disabled={pending !== undefined || location.trim() === ''}
              type="submit"
            >
              {pending === 'inspect' ? 'Inspecting…' : 'Inspect repository'}
            </Button>
          )}
        </form>
        {message === '' ? null : (
          <p aria-live="polite" className="notice error">
            {message}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
