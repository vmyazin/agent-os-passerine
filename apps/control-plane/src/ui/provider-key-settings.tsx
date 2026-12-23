'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useClientReady } from './use-client-ready';
import { Button } from './button';

export interface ProviderCredentialView {
  readonly provider: string;
  readonly providerLabel: string;
  readonly apiKeyVariable: string;
  readonly source: 'database' | 'environment' | 'none';
  readonly hint?: string;
  readonly updatedAt?: string;
}

function describe(credential: ProviderCredentialView): string {
  switch (credential.source) {
    case 'database':
      return credential.hint === undefined
        ? 'Stored here, encrypted.'
        : `Stored here, encrypted · ends ${credential.hint}`;
    case 'environment':
      return `Environment · ${credential.apiKeyVariable}`;
    default:
      return 'No key. This provider cannot run.';
  }
}

/**
 * Adds, replaces and removes the API key each model provider runs on.
 *
 * The field is emptied the moment a key is submitted and no response ever
 * carries one back, so a key is on this page only while it is being typed.
 * What is shown instead is where the key comes from and its last four
 * characters, which is enough to recognise a credential and not enough to
 * use one.
 */
export function ProviderKeySettings({
  credentials,
  preview,
}: {
  readonly preview?: boolean;
  readonly credentials: readonly ProviderCredentialView[];
}) {
  const router = useRouter();
  const clientReady = useClientReady();
  const [removing, setRemoving] = useState<string>();
  const [editing, setEditing] = useState<string | undefined>(undefined);
  const [apiKey, setApiKey] = useState('');
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');

  const send = async (provider: string, init: RequestInit) => {
    setPending(true);
    try {
      const response = await fetch(
        `/api/settings/provider-keys/${encodeURIComponent(provider)}`,
        init,
      );
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setMessage(body.error?.message ?? 'Could not save the key.');
        return false;
      }
      router.refresh();
      return true;
    } finally {
      setPending(false);
    }
  };

  const save = async (provider: string) => {
    if (pending || apiKey.trim() === '') return;
    setMessage('Saving…');
    const key = apiKey;
    // Cleared before the request resolves: the value has no reason to stay in
    // the field, and a failed save should not leave it sitting there.
    setApiKey('');
    if (
      await send(provider, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: key }),
      })
    ) {
      setEditing(undefined);
      setMessage('Saved. Runs will use it from now on.');
    }
  };

  const remove = async (provider: string) => {
    if (pending) return;
    setMessage('Removing…');
    setRemoving(undefined);
    if (await send(provider, { method: 'DELETE' }))
      setMessage('Removed. Any environment variable applies again.');
  };

  const connected = credentials.filter((key) => key.source !== 'none');
  const unused = credentials.filter((key) => key.source === 'none');
  const choose = (provider?: string) => {
    setApiKey('');
    setMessage('');
    setEditing(provider);
    setRemoving(undefined);
  };
  const keyEntry = (key: ProviderCredentialView) => (
    <div className="provider-key-entry">
      <label>
        {key.providerLabel} API key
        <input
          type="password"
          autoComplete="off"
          placeholder="Paste the key"
          spellCheck={false}
          disabled={!clientReady || pending}
          value={apiKey}
          onChange={(event) => setApiKey(event.target.value)}
        />
      </label>
      <p className="settings-preview">
        {preview
          ? 'Stored encrypted in memory until restart.'
          : 'Stored encrypted.'}{' '}
        Proposals and runs across all projects use this key instead of{' '}
        {key.apiKeyVariable}. API usage is metered.
      </p>
      <div className="button-row">
        <Button
          disabled={pending || !apiKey.trim()}
          onClick={() => void save(key.provider)}
        >
          {pending ? 'Saving…' : 'Save key'}
        </Button>
        <Button
          variant="quiet"
          disabled={!clientReady || pending}
          onClick={() => choose()}
        >
          Cancel
        </Button>
      </div>
    </div>
  );
  return (
    <section aria-label="API keys">
      {connected.map((key) => (
        <div className="provider-key" key={key.provider}>
          <div>
            <strong>{key.providerLabel}</strong>{' '}
            <span className="connection-ready">API key</span>
            <p className="settings-preview">{describe(key)}</p>
          </div>
          {editing === key.provider ? (
            keyEntry(key)
          ) : removing === key.provider ? (
            <div>
              <p>
                Remove the saved key? Runs using {key.providerLabel} need{' '}
                {key.apiKeyVariable} to continue.
              </p>
              <div className="button-row">
                <Button
                  disabled={!clientReady || pending}
                  onClick={() => void remove(key.provider)}
                >
                  Remove key
                </Button>
                <Button
                  variant="quiet"
                  disabled={!clientReady || pending}
                  onClick={() => choose()}
                >
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <div className="button-row">
              <Button
                size="sm"
                variant="secondary"
                disabled={!clientReady || pending}
                onClick={() => choose(key.provider)}
              >
                {key.source === 'database' ? 'Replace key' : 'Override key'}
              </Button>
              {key.source === 'database' && (
                <Button
                  size="sm"
                  variant="quiet"
                  disabled={!clientReady || pending}
                  onClick={() => {
                    choose();
                    setRemoving(key.provider);
                  }}
                >
                  Remove
                </Button>
              )}
            </div>
          )}
        </div>
      ))}
      {unused.length > 0 && (
        <details
          className="connect-provider"
          onToggle={(event) => {
            if (
              !event.currentTarget.open &&
              unused.some((key) => key.provider === editing)
            )
              choose();
          }}
        >
          <summary>
            {connected.length ? 'Add another API key' : 'Add an API key'}
          </summary>
          <label>
            Provider
            <select
              value={
                unused.some((key) => key.provider === editing) ? editing : ''
              }
              disabled={!clientReady || pending}
              onChange={(event) => choose(event.target.value)}
            >
              <option value="">Choose a provider</option>
              {unused.map((key) => (
                <option value={key.provider} key={key.provider}>
                  {key.providerLabel} · API key
                </option>
              ))}
            </select>
          </label>
          {unused
            .filter((key) => key.provider === editing)
            .map((key) => (
              <div key={key.provider}>{keyEntry(key)}</div>
            ))}
        </details>
      )}
      <p aria-live="polite" id="provider-key-message">
        {message}
      </p>
    </section>
  );
}
