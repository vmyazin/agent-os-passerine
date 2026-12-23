'use client';

import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState, useTransition } from 'react';
import type { RunModelOption } from '../application/control-plane-service';
import { Button } from './button';
import { CopyLogButton } from './copy-log-button';
import { CheckIcon, RotateCcwIcon } from './icons';

interface Props {
  readonly projectChoice?: boolean;
  readonly subscriptions: readonly RunModelOption[];
  readonly current: string;
  readonly localSetup: boolean;
  readonly canConfirmCredits: boolean;
  readonly disabled: boolean;
  readonly onSetDefault: (id: string) => void;
}

export function SubscriptionConnections(props: Props) {
  const router = useRouter();
  const [checking, startTransition] = useTransition();
  const [checked, setChecked] = useState(false);
  const [expanded, setExpanded] = useState<string>();
  const guide = props.subscriptions.find((option) => option.id === expanded);
  const refresh = useCallback(() => {
    setChecked(true);
    startTransition(() => router.refresh());
  }, [router]);
  useEffect(() => {
    if (
      !guide ||
      guide.available ||
      guide.subscriptionStatus === 'credit_check_required' ||
      checking ||
      props.disabled
    )
      return;
    // A CLI login happens in another window. Recheck when the operator returns.
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [guide, checking, props.disabled, refresh]);
  return (
    <>
      <div className="connections-heading">
        <h2 id="agents-heading">Agents and connections</h2>
        <Button
          icon={RotateCcwIcon}
          size="sm"
          variant="quiet"
          disabled={props.disabled || checking}
          onClick={refresh}
        >
          {checking ? 'Checking…' : 'Check again'}
        </Button>
      </div>
      <p className="settings-preview" role="status">
        {checking
          ? 'Checking subscription sign-ins…'
          : checked
            ? 'Subscription status updated.'
            : props.localSetup
              ? 'Use your existing sign-in on this computer. No API key needed.'
              : 'Use a subscription signed in on the worker. No API key needed.'}
      </p>
      <div className="subscription-list">
        {props.subscriptions.map((option) => (
          <SubscriptionRow
            key={option.id + option.subscriptionStatus}
            projectChoice={!!props.projectChoice}
            option={option}
            active={option.id === props.current}
            open={guide === option}
            toggle={() => setExpanded(guide === option ? undefined : option.id)}
            disabled={props.disabled || checking}
            localSetup={props.localSetup}
            canConfirmCredits={props.canConfirmCredits}
            onSetDefault={props.onSetDefault}
            refresh={refresh}
          />
        ))}
      </div>
    </>
  );
}

function SubscriptionRow({
  projectChoice,
  option,
  active,
  open,
  toggle,
  disabled,
  localSetup,
  canConfirmCredits,
  onSetDefault,
  refresh,
}: Omit<Props, 'subscriptions' | 'current'> & {
  option: RunModelOption;
  active: boolean;
  open: boolean;
  toggle: () => void;
  refresh: () => void;
}) {
  const [confirmed, setConfirmed] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState('');
  const codex = option.provider === 'codex';
  const name = codex ? 'Codex' : 'Claude Code';
  const status = option.subscriptionStatus!;
  const statusText = {
    ready: 'Connected',
    missing: localSetup ? 'Not detected' : 'Not configured',
    login_required: 'Sign-in required',
    unavailable: 'Check failed',
    credit_check_required: canConfirmCredits ? 'Signed in' : 'Check billing',
  }[status];

  async function connect() {
    if (!confirmed || disabled || connecting) return;
    setConnecting(true);
    setError('');
    try {
      const result = await fetch('/api/settings/claude-credits', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paidCreditsDisabled: confirmed }),
      });
      if (!result.ok) {
        setError(
          'Could not connect Claude Code. Check the sign-in and try again.',
        );
        return;
      }
      refresh();
    } catch {
      setError('Could not reach Agent OS. Try again.');
    } finally {
      setConnecting(false);
    }
  }
  return (
    <section
      className="subscription-row"
      aria-labelledby={option.provider + '-title'}
    >
      <div className="subscription-summary">
        <span
          aria-hidden="true"
          className={'subscription-icon ' + option.provider}
        >
          {codex ? (
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="m5 6 6 6-6 6m8 0h6" />
            </svg>
          ) : (
            <svg
              viewBox="0 0 24 24"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
            >
              {[0, 30, 60, 90, 120, 150].map((angle) => (
                <path
                  key={angle}
                  transform={'rotate(' + angle + ' 12 12)'}
                  d="M3 12h18"
                />
              ))}
            </svg>
          )}
        </span>
        <div>
          <div className="subscription-title">
            <h3 id={option.provider + '-title'}>{name}</h3>
            <span
              className={
                option.available ? 'connection-ready' : 'connection-status'
              }
            >
              {statusText}
            </span>
          </div>
          <p className="settings-preview">
            {codex ? 'ChatGPT subscription' : 'Claude subscription'}
          </p>
        </div>
        {option.available ? (
          active ? (
            <strong className="subscription-default">
              <CheckIcon /> Default
            </strong>
          ) : (
            <Button
              size="sm"
              variant="secondary"
              disabled={disabled}
              aria-label={
                projectChoice
                  ? 'Use ' + name + ' for this project'
                  : 'Set ' + name + ' as default'
              }
              onClick={() => onSetDefault(option.id)}
            >
              {projectChoice ? 'Use for this project' : 'Set as default'}
            </Button>
          )
        ) : (
          <Button
            size="sm"
            variant="secondary"
            aria-expanded={open}
            aria-controls={open ? option.provider + '-setup' : undefined}
            disabled={disabled || connecting}
            onClick={() => {
              toggle();
              setError('');
              setConfirmed(false);
            }}
          >
            {open
              ? 'Close'
              : status === 'credit_check_required'
                ? 'Finish setup'
                : status === 'unavailable'
                  ? 'Troubleshoot'
                  : 'Connect ' + name}
          </Button>
        )}
      </div>
      {open && !option.available && (
        <div className="subscription-guide" id={option.provider + '-setup'}>
          {status === 'credit_check_required' ? (
            <>
              <p>
                Turn off paid usage credits in{' '}
                <a
                  href="https://claude.ai/settings/usage"
                  target="_blank"
                  rel="noreferrer"
                >
                  Claude usage settings
                </a>
                . Agent OS can’t check or change this setting.
              </p>
              {canConfirmCredits ? (
                <>
                  <label className="billing-consent">
                    <input
                      type="checkbox"
                      checked={confirmed}
                      disabled={connecting || disabled}
                      onChange={(e) => setConfirmed(e.target.checked)}
                    />
                    I’ve turned off paid usage credits for this account.
                  </label>
                  <div className="button-row">
                    <Button
                      disabled={!confirmed || connecting || disabled}
                      onClick={() => void connect()}
                    >
                      {connecting ? 'Connecting…' : 'Connect Claude Code'}
                    </Button>
                    <span className="settings-preview">
                      Confirm again after restarting Agent OS.
                    </span>
                  </div>
                  {error && <p role="alert">{error}</p>}
                </>
              ) : (
                <p>
                  Once you’ve checked, set{' '}
                  <code>AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED=true</code> on the
                  worker and restart Agent OS.
                </p>
              )}
            </>
          ) : (
            <SignInSteps
              codex={codex}
              status={status}
              localSetup={localSetup}
            />
          )}
        </div>
      )}
    </section>
  );
}

function SignInSteps({
  codex,
  status,
  localSetup,
}: {
  codex: boolean;
  status: NonNullable<RunModelOption['subscriptionStatus']>;
  localSetup: boolean;
}) {
  const login = codex ? 'codex login' : 'claude auth login';
  const bin = codex ? 'AGENTOS_CODEX_BIN' : 'AGENTOS_CLAUDE_BIN';
  const which = codex ? 'command -v codex' : 'command -v claude';
  return (
    <>
      {status === 'missing' && (
        <p>
          Install{' '}
          {codex ? (
            <a
              href="https://developers.openai.com/codex/cli/"
              target="_blank"
              rel="noreferrer"
            >
              Codex CLI
            </a>
          ) : (
            <a
              href="https://code.claude.com/docs/en/setup"
              target="_blank"
              rel="noreferrer"
            >
              Claude Code
            </a>
          )}{' '}
          if needed.
        </p>
      )}
      {status === 'unavailable' && (
        <p>Check that the client is up to date and can run on the worker.</p>
      )}
      <p>
        Run this in Terminal {localSetup ? 'on this computer' : 'on the worker'}{' '}
        and sign in with{' '}
        {codex ? 'ChatGPT' : 'a personal Claude Pro, Max or Ultra account'}.
      </p>
      <div className="subscription-command">
        <code>{login}</code>
        <CopyLogButton text={login} label={'Copy ' + login} />
      </div>
      {(status === 'missing' || status === 'unavailable') && (
        <details open={!localSetup}>
          <summary>
            {localSetup ? 'Installed somewhere else?' : 'Configure the worker'}
          </summary>
          <p>
            Set <code>{bin}</code> in the worker’s environment to the absolute
            path from <code>{which}</code> and restart Agent OS.
          </p>
        </details>
      )}
      <p>
        Return here to check your sign-in automatically, or select{' '}
        <strong>Check again</strong>.
      </p>
    </>
  );
}
