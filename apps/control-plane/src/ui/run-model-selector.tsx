'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition, type ReactNode } from 'react';
import { SubscriptionConnections } from './subscription-connections';
import type { RunModelOption } from '../application/control-plane-service';
import { useClientReady } from './use-client-ready';
import { Button } from './button';

/** The value that means "no global choice"; each project decides for itself. */
const PROJECT_DEFAULT = '';

export type RunModelOptionView = RunModelOption;

export function RunModelSelector({
  options,
  selectedId,
  localSetup,
  canConfirmCredits,
  children,
}: {
  readonly options: readonly RunModelOptionView[];
  readonly selectedId?: string;
  readonly localSetup: boolean;
  readonly canConfirmCredits: boolean;
  readonly children: ReactNode;
}) {
  const router = useRouter();
  const clientReady = useClientReady();
  const current = selectedId ?? PROJECT_DEFAULT;
  const [choice, setChoice] = useState(current);
  const [saving, setSaving] = useState(false);
  const [refreshing, startTransition] = useTransition();
  const pending = saving || refreshing;
  const [message, setMessage] = useState('');
  const chosen = options.find((option) => option.id === choice);
  const currentIsSubscription = options.some(
    (option) => option.id === current && option.subscriptionStatus,
  );
  const leavingSubscription =
    currentIsSubscription && !chosen?.subscriptionStatus;
  const [allowPaid, setAllowPaid] = useState(false);
  // Setup lives above. Keep an unavailable saved choice visible so losing a
  // connection never looks like a switch to project defaults.
  const selectable = options.filter(
    (option) =>
      option.available || option.id === current || option.id === choice,
  );
  const providers = [
    ...new Map(
      selectable.map((option) => [option.provider, option.providerLabel]),
    ),
  ];

  const save = async (modelId = choice) => {
    const target = options.find((option) => option.id === modelId);
    const needsConsent = currentIsSubscription && !target?.subscriptionStatus;
    if (pending || modelId === current || (needsConsent && !allowPaid)) return;
    setSaving(true);
    setMessage('Saving…');
    try {
      const response = await fetch('/api/settings/run-model', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          modelId: modelId === PROJECT_DEFAULT ? null : modelId,
          ...(needsConsent ? { allowPaid } : {}),
        }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setMessage(body.error?.message ?? 'Could not save the model.');
        return;
      }
      setChoice(modelId);
      setAllowPaid(false);
      setMessage('Saved. New runs will use it.');
      startTransition(() => router.refresh());
    } catch {
      setMessage(
        'Could not save the model. Check your connection and try again.',
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div id="connections">
        <SubscriptionConnections
          subscriptions={options.filter((option) => option.subscriptionStatus)}
          current={current}
          localSetup={localSetup}
          canConfirmCredits={canConfirmCredits}
          disabled={!clientReady || pending}
          onSetDefault={(id) => void save(id)}
        />
        {children}
      </div>
      <div className="settings-control" id="run-model-settings">
        <label htmlFor="run-model">Default model for new runs</label>
        <p className="settings-preview">
          Applies to proposals and new runs across projects. Active runs keep
          their model.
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
              {selectable
                .filter((option) => option.provider === provider)
                .map((option) => (
                  <option
                    disabled={!option.available}
                    key={option.id}
                    value={option.id}
                  >
                    {option.label}
                    {!option.available && ' — unavailable'}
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
              pending ||
              choice === current ||
              chosen?.available === false ||
              (leavingSubscription && !allowPaid)
            }
            onClick={() => void save()}
          >
            {saving ? 'Saving…' : 'Save model'}
          </Button>
        </div>
        <p aria-live="polite" id="run-model-message">
          {message}
        </p>
      </div>
    </>
  );
}
