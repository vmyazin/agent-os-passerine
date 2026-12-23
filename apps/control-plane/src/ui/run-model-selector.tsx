'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import type { RunModelOption } from '../application/control-plane-service';
import { useClientReady } from './use-client-ready';
import { Button } from './button';

/** The value that means "no global choice"; each project decides for itself. */
const PROJECT_DEFAULT = '';

export type RunModelOptionView = RunModelOption;

function availability(option: RunModelOptionView) {
  if (option.available) return '';
  switch (option.subscriptionStatus) {
    case 'missing':
      return ' — CLI not configured';
    case 'login_required':
      return ' — sign-in required';
    case 'credit_check_required':
      return ' — check usage credits';
    case 'unavailable':
      return ' — CLI unavailable';
    default:
      return ' — no API key configured';
  }
}

/**
 * Chooses the model every run uses.
 *
 * Options are grouped by provider, because that is how an operator thinks
 * about the choice and how credentials are held. A provider with no API key
 * on this deployment is shown but not selectable: hiding it would make a
 * missing key look like a missing feature.
 */
export function RunModelSelector({
  options,
  selectedId,
}: {
  readonly options: readonly RunModelOptionView[];
  readonly selectedId?: string;
}) {
  const router = useRouter();
  const clientReady = useClientReady();
  const current = selectedId ?? PROJECT_DEFAULT;
  const [choice, setChoice] = useState(current);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const chosen = options.find((option) => option.id === choice);
  const leavingSubscription =
    options.some(
      (option) => option.id === current && option.subscriptionStatus,
    ) && !chosen?.subscriptionStatus;
  const [allowPaid, setAllowPaid] = useState(false);
  const providers = [
    ...new Map(
      options.map((option) => [option.provider, option.providerLabel]),
    ),
  ];

  const save = async () => {
    if (pending || choice === current || (leavingSubscription && !allowPaid))
      return;
    setPending(true);
    setMessage('Saving…');
    try {
      const response = await fetch('/api/settings/run-model', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: choice === PROJECT_DEFAULT ? null : choice,
          ...(leavingSubscription ? { allowPaid } : {}),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setMessage(body.error?.message ?? 'Could not save the model.');
        return;
      }
      setMessage('Saved. New runs will use it.');
      router.refresh();
    } finally {
      setPending(false);
    }
  };

  return (
    <div className="settings-control" id="run-model-settings">
      <label htmlFor="run-model">Default model for new runs</label>
      <p className="settings-preview">
        Applies to all roles across projects. Active runs keep their model.
      </p>
      <select
        aria-describedby="run-model-detail run-model-message"
        id="run-model"
        disabled={!clientReady || pending}
        onChange={(event) => {
          setChoice(event.target.value);
          setAllowPaid(false);
          setMessage('');
        }}
        value={choice}
      >
        <option value={PROJECT_DEFAULT}>Use each project’s default</option>
        {providers.map(([provider, providerLabel]) => (
          <optgroup key={provider} label={providerLabel}>
            {options
              .filter((option) => option.provider === provider)
              .map((option) => (
                <option
                  disabled={!option.available}
                  key={option.id}
                  value={option.id}
                >
                  {option.label}
                  {availability(option)}
                </option>
              ))}
          </optgroup>
        ))}
      </select>
      <p className="settings-preview" id="run-model-detail">
        {chosen === undefined
          ? 'Projects using API models pay per use.'
          : chosen.subscriptionStatus
            ? 'Remaining quota is unknown. Runs stop at the subscription limit or during outages. There is no automatic switch to paid API usage.'
            : `Metered API requests go to ${chosen.providerLabel} as ${chosen.model}.`}
      </p>
      {leavingSubscription && (
        <label className="billing-consent">
          <input
            type="checkbox"
            checked={allowPaid}
            disabled={!clientReady || pending}
            onChange={(event) => setAllowPaid(event.target.checked)}
          />{' '}
          I approve possible API charges for future runs across all projects.
        </label>
      )}
      <div className="button-row">
        <Button
          disabled={
            pending || choice === current || (leavingSubscription && !allowPaid)
          }
          onClick={() => void save()}
        >
          {pending ? 'Saving…' : 'Save model'}
        </Button>
      </div>
      <p aria-live="polite" id="run-model-message">
        {message}
      </p>
    </div>
  );
}
