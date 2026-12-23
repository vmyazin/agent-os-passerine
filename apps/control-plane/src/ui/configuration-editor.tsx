'use client';

import { useState } from 'react';
import type { z } from 'zod';
import type {
  configurationPlanSchema,
  configurationProjectionSchema,
} from '../http/contracts';
import { useClientReady } from './use-client-ready';
import { Button } from './button';

type Preview = z.infer<typeof configurationPlanSchema>;
export type AppliedConfiguration = z.infer<
  typeof configurationProjectionSchema
>;

async function submit<T>(path: string, body: object) {
  const response = await fetch(path, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Idempotency-Key': crypto.randomUUID(),
    },
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok && result.error?.code === 'configuration_stale')
    throw new Error(
      'A newer revision was saved. Preview your changes again before applying.',
    );
  if (!response.ok)
    throw new Error(result.error?.message ?? 'The request was refused.');
  return result as T;
}

function displayValue(path: string, value: string | undefined) {
  if (value === undefined) return '—';
  if (
    /^budgets\.(daily|workflow)Microdollars$/.test(path) &&
    /^\d+$/.test(value)
  )
    return '$' + Number(value) / 1_000_000;
  return value;
}

function ChangePreview({ plan }: { plan: Preview }) {
  return (
    <section
      className="configuration-plan"
      aria-label="Configuration preview"
      aria-live="polite"
    >
      <h3>
        {plan.fromRevision === null ? 'First revision' : 'Review changes'} ·{' '}
        {plan.name}
      </h3>
      <p>
        <code>{plan.repository}</code> · {plan.branch}
      </p>
      {plan.fromRevision !== null && (
        <p>Current revision {plan.fromRevision}</p>
      )}
      {plan.repositorySha && plan.previousSha !== plan.repositorySha && (
        <p>
          Commit · {plan.previousSha && <>{plan.previousSha.slice(0, 12)} → </>}
          <code>{plan.repositorySha.slice(0, 12)}</code>
        </p>
      )}
      {!plan.changed ? (
        <p>No changes to apply.</p>
      ) : plan.fromRevision === null ? (
        <p>
          Applying saves the first configuration for this repository. Starting a
          run is a separate step.
        </p>
      ) : (
        <>
          {plan.changeCount > 0 && (
            <p>
              {plan.changeCount === plan.changes.length
                ? plan.changeCount
                : `Showing ${plan.changes.length} of ${plan.changeCount}`}{' '}
              {plan.changeCount === 1 ? 'change' : 'changes'}
            </p>
          )}
          {plan.changes.length > 0 && (
            <ul>
              {plan.changes.map((change) => (
                <li key={change.path}>
                  <code>{change.path}</code> <strong>{change.kind}</strong>{' '}
                  {displayValue(change.path, change.before)} →{' '}
                  {displayValue(change.path, change.after)}
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

export function ConfigurationEditor({
  projectId,
  yaml,
  onChange,
  onApplied,
  onCancel,
  onBusyChange,
  disabled = false,
}: {
  projectId: string | null;
  yaml: string;
  onChange: (yaml: string) => void;
  onApplied: (result: AppliedConfiguration) => void;
  onCancel?: () => void;
  onBusyChange?: (busy: boolean) => void;
  disabled?: boolean;
}) {
  const clientReady = useClientReady();
  const [preview, setPreview] = useState<{
    plan: Preview;
    yaml: string;
    projectId: string | null;
  }>();
  const [pending, setPending] = useState<'preview' | 'apply'>();
  const [message, setMessage] = useState('');
  const plan =
    preview?.yaml === yaml && preview.projectId === projectId
      ? preview.plan
      : undefined;
  async function review() {
    if (pending || !yaml.trim()) return;
    onBusyChange?.(true);
    setPending('preview');
    setMessage('');
    setPreview(undefined);
    try {
      const plan = await submit<Preview>('/api/configuration/plan', {
        yaml,
        projectId,
      });
      setPreview({ plan, yaml, projectId });
    } catch (error) {
      setMessage(
        error instanceof Error
          ? error.message
          : 'Could not preview the configuration.',
      );
    } finally {
      setPending(undefined);
      onBusyChange?.(false);
    }
  }
  async function apply() {
    if (pending || disabled || !plan?.signature) return;
    onBusyChange?.(true);
    setPending('apply');
    setMessage('');
    const { fromRevision, fromDigest, repositorySha, signature } = plan;
    try {
      const result = await submit<AppliedConfiguration>('/api/setup/apply', {
        yaml,
        projectId,
        preview: {
          projectId: plan.projectId,
          fromRevision,
          fromDigest,
          repositorySha,
          signature,
        },
      });
      setPreview(undefined);
      onApplied(result);
    } catch (error) {
      setPreview(undefined);
      setMessage(
        error instanceof Error
          ? error.message
          : 'Could not apply changes. Preview again.',
      );
    } finally {
      setPending(undefined);
      onBusyChange?.(false);
    }
  }
  return (
    <div className="configuration-editor">
      <label>
        Project configuration YAML
        <textarea
          className="code-field"
          rows={13}
          spellCheck={false}
          disabled={!clientReady || !!pending}
          placeholder="Paste the complete configuration for this repository"
          value={yaml}
          onChange={(event) => {
            setPreview(undefined);
            setMessage('');
            onChange(event.target.value);
          }}
        />
      </label>
      {plan && <ChangePreview plan={plan} />}
      {message && <p role="alert">{message}</p>}
      <div className="editor-actions">
        <Button
          variant={plan?.changed ? 'secondary' : 'primary'}
          disabled={!clientReady || !!pending || !yaml.trim()}
          onClick={() => void review()}
        >
          {pending === 'preview' ? 'Checking…' : 'Preview changes'}
        </Button>
        <Button
          variant={plan?.changed ? 'primary' : 'secondary'}
          disabled={disabled || !!pending || !plan?.signature}
          onClick={() => void apply()}
        >
          {pending === 'apply' ? 'Applying…' : 'Apply configuration'}
        </Button>
        {onCancel && (
          <Button
            variant="quiet"
            disabled={!clientReady || !!pending}
            onClick={onCancel}
          >
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

export function ProjectConfigurationEditor({
  projectId,
  initialYaml,
  initiallyOpen = false,
}: {
  projectId: string;
  initialYaml: string;
  initiallyOpen?: boolean;
}) {
  const clientReady = useClientReady();
  const [open, setOpen] = useState(initiallyOpen);
  const [yaml, setYaml] = useState(initialYaml);
  if (!open)
    return (
      <Button
        variant="secondary"
        disabled={!clientReady}
        onClick={() => setOpen(true)}
      >
        Edit configuration
      </Button>
    );
  return (
    <div className="editor-stack">
      <p>
        {initialYaml
          ? 'Preview your changes before saving a new revision.'
          : 'Paste the original YAML with all environment values. Masked values cannot be applied.'}{' '}
        <a href="/setup?advanced=1">Set up a different repository</a>
      </p>
      <ConfigurationEditor
        projectId={projectId}
        yaml={yaml}
        onChange={setYaml}
        onCancel={() => {
          setYaml(initialYaml);
          setOpen(false);
        }}
        onApplied={() =>
          location.replace(
            '/projects/' +
              encodeURIComponent(projectId) +
              '/settings?updated=1',
          )
        }
      />
    </div>
  );
}
