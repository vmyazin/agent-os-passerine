'use client';
import { StartRunForm } from './start-run-form';
import { type ComponentProps, useState, useSyncExternalStore } from 'react';
import {
  AlphaProgress,
  notifyAlphaChange,
  useProgressRefresh,
} from './alpha-progress';
import type { PlanningOptions } from '../application/alpha-agent';
import type { AlphaProgressState } from './alpha-progress-model';
import { AlphaComparison } from './alpha-comparison';
import { AlphaReview } from './alpha-review';
import type { AlphaEvidence, AlphaRecord, AlphaPlan } from '@agentos/core';
import { Button } from './button';
import { ProjectAnswerForm } from './project-answer-form';
import { ChevronRightIcon } from './icons';

const subscribe = () => () => {};
export function PlanDetails({
  plan,
  reviewOnly,
}: {
  plan: AlphaPlan;
  reviewOnly?: boolean;
}) {
  return (
    <div className="alpha-details">
      <h3>{plan.summary}</h3>
      <div className="alpha-columns">
        <div>
          <strong>Assumptions</strong>
          <p>{plan.assumptions.join(' · ') || 'None'}</p>
        </div>
        <div>
          <strong>Out of scope</strong>
          <p>{plan.exclusions.join(' · ') || 'None'}</p>
        </div>
      </div>
      {plan.milestones.map((m, i) => (
        <div key={m.id} className="alpha-mile">
          {plan.milestones.length > 1 && (
            <p className="eyebrow">Milestone {i + 1}</p>
          )}
          {m.title !== plan.summary && <h3>{m.title}</h3>}
          {plan.journeys
            .filter((j) => m.journeyIds.includes(j.id))
            .map((j) => (
              <div key={j.id}>
                <strong>{j.outcome}</strong>
                <p>Try it with {j.sample}</p>
                {j.manual ? (
                  <p>
                    Manual check · {j.manual.procedure} → {j.manual.expected}
                  </p>
                ) : (
                  <details>
                    <summary>Test steps</summary>
                    <ol>
                      {j.steps.map((s, n) => (
                        <li key={n}>
                          {s.action === 'click'
                            ? 'Click ' + s.label
                            : s.action === 'expect'
                              ? 'Expect ' +
                                s.label +
                                ' to show “' +
                                s.value +
                                '”'
                              : 'Enter “' + s.value + '” in ' + s.label}
                        </li>
                      ))}
                    </ol>
                  </details>
                )}
              </div>
            ))}
        </div>
      ))}
      <div className="plan-permissions">
        <p>
          {reviewOnly ? 'Proposed file' : 'Can edit'}{' '}
          <code>{[...new Set(plan.tasks.map((t) => t.path))].join(', ')}</code>
        </p>
        <details>
          <summary>
            Inspect {plan.tasks.length} ordered{' '}
            {plan.tasks.length === 1 ? 'task' : 'tasks'}
          </summary>
          {plan.tasks.map((t, i) => (
            <div key={t.id}>
              <strong>
                {i + 1}. {t.title}
              </strong>
              <p>{t.description}</p>
              <p>
                <code>{t.path}</code> must contain <code>{t.contains}</code> ·{' '}
                {t.after.length
                  ? 'After ' +
                    t.after
                      .map((id) => plan.tasks.find((a) => a.id === id)?.title)
                      .join(', ')
                  : 'No prerequisites'}
              </p>
            </div>
          ))}
        </details>
      </div>
    </div>
  );
}
const pendingActions = {
  save: [
    'Saving your brief',
    'Your draft will be available on the homepage.',
    0,
  ],
  generate: [
    'Preparing your proposal',
    'Requesting a plan from your selected agent.',
    0,
  ],
  answer: [
    'Saving your answer',
    'You can request the updated proposal next.',
    0,
  ],
  approve: [
    'Starting delivery',
    'Checking the approved plan and preparing the first task.',
    1,
  ],
  pause: ['Pausing delivery', 'Withdrawing permission for new tasks.', 2],
  fresh: [
    'Saving a fresh brief',
    'Keeping previous deliveries and evidence in history.',
    0,
  ],
  discard: ['Discarding draft', 'Updating your project.', 0],
  decline: ['Restoring the previous plan', 'Declining the proposed change.', 1],
} as const;
export function AlphaPanel({
  openBrief,
  canRunApp,
  feature,
  preserved,
  remaining,
  progress,
  projectId,
  record,
  evidence,
  prior,
  previous,
  planning,
  plannerLabel,
  timeZone,
}: {
  feature: Omit<
    ComponentProps<typeof StartRunForm>,
    'projectId' | 'label' | 'alternative' | 'baseRunId'
  >;
  openBrief: boolean;
  canRunApp: boolean;
  preserved: string[];
  remaining: number | null;
  projectId: string;
  progress: AlphaProgressState | null;
  record: AlphaRecord | null;
  evidence: AlphaEvidence | null;
  prior: AlphaRecord | null;
  previous?: { runId: string; sha: string } | undefined;
  planning: PlanningOptions;
  plannerLabel: string;
  timeZone: string;
}) {
  const ready = useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
  const current = record?.status === 'discarded' ? null : record;
  const [open, setOpen] = useState(!!current || (openBrief && !record));
  const [expanded, setExpanded] = useState(false);
  const [fresh, setFresh] = useState('');
  const [brief, setBrief] = useState(current?.brief ?? '');
  const [choice, setChoice] = useState(current?.plannerModelId ?? '');
  const agent = planning.choose
    ? planning.agents.find((a) => a.request.modelId === choice)
    : planning.agents[0];
  const canApprove =
    agent?.available &&
    agent.request.mode === 'project' &&
    agent.request.modelId === current?.source?.modelId;

  const [busy, setBusy] = useState<AlphaProgressState | null>(null);
  useProgressRefresh(
    !busy &&
      !!current &&
      ['planning', 'running', 'activating', 'authorized', 'verifying'].includes(
        current.status,
      ),
  );
  const [error, setError] = useState('');
  const changed = brief.trim() !== current?.brief;
  // AlphaReview presents the missing-evidence error in place of a stale ready status.
  const missingEvidence =
    !evidence && (current?.status === 'ready' || current?.status === 'manual');
  const display =
    busy ?? (current && !changed && !missingEvidence ? progress : null);
  async function send(action: keyof typeof pendingActions, extra: object = {}) {
    if (busy) return;
    const [title, detail, stage] = pendingActions[action];
    setBusy({
      title,
      detail,
      stage,
      since: new Date().toISOString(),
      active: true,
      attention: false,
      runId: undefined,
    });
    document.getElementById('alpha')?.scrollIntoView({ block: 'start' });
    notifyAlphaChange();
    setError('');
    try {
      const response = await fetch('/api/alpha', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectId,
          revision: record?.revision ?? 0,
          key: crypto.randomUUID(),
          action,
          ...extra,
        }),
      });
      if (!response.ok)
        throw new Error(
          (await response.json()).error?.message ?? 'The action was refused.',
        );
      notifyAlphaChange();
      location.reload();
    } catch (e) {
      setBusy(null);
      setError(
        e instanceof Error ? e.message : 'Refresh to check this request.',
      );
    }
  }
  const status = current?.status;
  const required = current?.plan?.tasks.length ?? 0;
  const insufficient = remaining !== null && required > remaining;
  const expired =
    current?.expiresAt && ready
      ? Date.parse(current.expiresAt) <= Date.now()
      : false;
  const editable =
    !status || ['draft', 'question', 'proposal'].includes(status);
  const question = status === 'question' ? current?.question : null;
  const discard = editable && current && !current.replaces && (
    <Button variant="quiet" onClick={() => send('discard')}>
      Discard draft
    </Button>
  );
  const context = (
    <>
      {editable ? (
        <>
          <label>
            Project brief
            <textarea
              value={brief}
              rows={4}
              maxLength={4000}
              placeholder="Who is this for? What should they be able to do? What can wait?"
              onChange={(e) => setBrief(e.target.value)}
            />
          </label>
          {changed && (
            <Button
              disabled={!brief.trim()}
              onClick={() => send('save', { brief })}
            >
              Save draft
            </Button>
          )}
        </>
      ) : (
        <p>{current?.brief}</p>
      )}
      {current?.answers.map((a, i) => (
        <p key={i}>
          <strong>{a.question}</strong> {a.answer}
        </p>
      ))}
    </>
  );
  const usage = current?.calls ? (
    <small>
      {current.calls} planning request{current.calls === 1 ? '' : 's'} ·{' '}
      {current.usage
        ? 'Last reported usage ' +
          current.usage.inputTokens +
          ' input and ' +
          current.usage.outputTokens +
          ' output tokens'
        : 'Usage unknown'}
    </small>
  ) : null;
  const planDocument = (
    <div className="alpha-details">
      {current?.reason && (
        <p>
          <strong>Change requested</strong> · {current.reason}
        </p>
      )}
      {current?.replaces && prior?.plan && editable && (
        <>
          {!changed && current.status === 'proposal' && (
            <AlphaComparison
              prior={prior}
              current={current}
              preserved={preserved}
            />
          )}
          <details>
            <summary>Compare previous scope and checks</summary>
            <PlanDetails plan={prior.plan} />
            <p>
              Previous agent · {prior.source?.modelId} · {prior.source?.command}
            </p>
            {prior.backlogId && (
              <a href={'#' + prior.backlogId}>Review preserved work</a>
            )}
          </details>
          <Button variant="secondary" onClick={() => send('decline')}>
            Decline scope change
          </Button>
        </>
      )}
      {question ? (
        <div className="alpha-question">
          {!changed && (
            <>
              <div>
                <h3>{question.question}</h3>
                <p>{question.impact}</p>
              </div>
              <ProjectAnswerForm
                key={current?.id}
                question={question.question}
                options={
                  'options' in question
                    ? question.options
                    : [{ answer: question.suggestion }]
                }
                fieldLabel="Your answer"
                maxLength={1000}
                submitLabel="Save answer"
                pending={!!busy}
                onAnswer={(answer) => void send('answer', { answer })}
              />
            </>
          )}
          <details className="alpha-context">
            <summary>
              <ChevronRightIcon />
              Project brief
              {current?.answers.length ? ' and previous answers' : ''}
            </summary>
            <div className="alpha-details">
              {context}
              {usage}
              {discard}
            </div>
          </details>
        </div>
      ) : status === 'proposal' ? (
        <details className="alpha-context">
          <summary>
            <ChevronRightIcon />
            Project brief and planning details
          </summary>
          <div className="alpha-details">
            {context}
            {usage}
            {current?.source && <code>{current.source.sha}</code>}
            {discard}
          </div>
        </details>
      ) : (
        context
      )}
      {(status === 'draft' || (status === 'planning' && !progress?.active)) &&
        !changed && (
          <>
            {planning.choose && planning.agents.length > 0 && (
              <div className="proposal-picker">
                <label htmlFor="proposal-agent">Proposal agent</label>
                <a href="/settings#connections">Manage connections</a>
                <select
                  id="proposal-agent"
                  disabled={!ready}
                  value={agent ? choice : ''}
                  onChange={(e) => setChoice(e.target.value)}
                >
                  <option value="">Choose an agent</option>
                  {planning.agents.map((a) => (
                    <option key={a.request.modelId} value={a.request.modelId}>
                      {a.label}
                      {a.request.billing === 'metered' ? ' · Metered API' : ''}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {agent?.available ? (
              <div className="proposal-context">
                <p>
                  {agent.request.billing === 'metered' ? (
                    <strong>
                      Metered API request. You’ll be charged for tokens used.
                    </strong>
                  ) : (
                    <>
                      One read-only request on your{' '}
                      {agent.request.modelId === 'codex/chatgpt'
                        ? 'ChatGPT'
                        : 'Claude'}{' '}
                      subscription. No paid fallback.
                    </>
                  )}
                  {agent.request.mode === 'brief' &&
                    ' Planning only. No files changed.'}
                </p>
                <details>
                  <summary>What gets shared?</summary>
                  <p>
                    Your brief, answers, project memory and any previous scope
                    and change request.
                    {agent.request.mode === 'project'
                      ? ' The agent also receives the committed index.html and approved test command.'
                      : ' No repository files are sent or tests run.'}
                  </p>
                </details>
              </div>
            ) : !planning.choose || !planning.agents.length ? (
              <p>
                {agent ? agent.name + ' is unavailable. ' : ''}
                <a href="/settings#connections">
                  Connect an agent in Settings
                </a>{' '}
                to generate a proposal.
              </p>
            ) : null}
            <Button
              disabled={!agent?.available}
              onClick={() => agent && send('generate', agent.request)}
            >
              {status === 'planning' ? 'Retry proposal' : 'Generate proposal'}
              {agent && ' with ' + agent.name}
            </Button>
          </>
        )}
      {!question && status !== 'proposal' && usage}
      {!changed && current?.plan && (
        <>
          <PlanDetails plan={current.plan} reviewOnly={!current.source} />
          {current.source ? (
            <div className="approval-terms">
              <p>
                {plannerLabel} · quota unknown · passed{' '}
                <code>{current.source.command}</code> ·{' '}
                {current.source.parentBranch ?? current.source.branch} ·{' '}
                <code>
                  {status === 'proposal'
                    ? current.source.sha.slice(0, 10)
                    : current.source.sha}
                </code>
              </p>
              <p>
                Limit of one attempt per task ·{' '}
                {current.source.subscription && (
                  <>
                    {' '}
                    {current.source.subscription.tasksPerDay} tasks/UTC day ·{' '}
                    {current.source.subscription.minutesPerAttempt} min/attempt
                    ·{' '}
                  </>
                )}{' '}
                expires{' '}
                {current.expiresAt &&
                  new Intl.DateTimeFormat('en', {
                    timeZone,
                    dateStyle: 'medium',
                    timeStyle: 'long',
                  }).format(new Date(current.expiresAt))}
              </p>
            </div>
          ) : (
            <p>
              Planned with {plannerLabel} · Review only. No files changed.
              {planning.preview
                ? ' This preview resets when the server restarts.'
                : ' To start a build, generate a new proposal with a subscription and a verified local project.'}
            </p>
          )}
        </>
      )}
    </div>
  );
  const start = (
    <StartRunForm
      {...feature}
      projectId={projectId}
      label={progress?.active ? 'Start a separate run' : 'Add a feature'}
      alternative={
        !open && (
          <Button
            variant="secondary"
            disabled={!ready}
            onClick={() => setOpen(true)}
          >
            Plan from a brief
          </Button>
        )
      }
    />
  );
  if (!open) return start;

  const accepted = current?.status === 'accepted';
  const compact =
    !busy &&
    (question || status === 'proposal' || (status === 'ready' && evidence));
  const checkCount = current?.plan?.journeys.length;
  const panel = (
    <>
      {!accepted && (
        <>
          <div className="section-heading">
            <h2>Alpha plan</h2>
            {compact && display && (
              <span role="status" className="alpha-question-status">
                {display.title}
              </span>
            )}
            {!display && !missingEvidence && (
              <small>{status ?? 'New brief'}</small>
            )}
          </div>
          {display &&
            !(status === 'proposal' && !current?.source && compact) && (
              <AlphaProgress progress={display} stagesOnly={!!compact} />
            )}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <div
        className="alpha-details"
        inert={!ready || !!busy}
        aria-busy={!!busy}
      >
        {current?.message && current.message !== display?.detail && (
          <p role="status">{current.message}</p>
        )}
        {current?.backlogId ? (
          <details>
            <summary>Approved plan and requirements</summary>
            {planDocument}
            {(status === 'ready' || accepted) && (
              <a href={'#' + current.backlogId}>View backlog</a>
            )}
          </details>
        ) : (
          planDocument
        )}
        {current?.status === 'proposal' && !changed && current.source && (
          <>
            <p>
              Approval starts these tasks in order. A failed attempt or changed
              permissions stops work. You decide when to merge.
            </p>
            <p>
              <strong>
                {required} tasks planned · {remaining} remaining today
              </strong>{' '}
              · Resets at midnight UTC
            </p>
            {!canApprove ? (
              <p role="alert">
                The planning agent is no longer selected or available. Check
                Settings or generate a new proposal.
              </p>
            ) : expired ? (
              <p role="alert">
                Approval expired. Return to draft and generate a new proposal.
              </p>
            ) : insufficient ? (
              <p role="alert">
                Return to draft to narrow the scope.
                {required <= (current.source?.subscription.tasksPerDay ?? 0)
                  ? ' You can also refresh after midnight UTC if the proposal is still valid.'
                  : ''}
              </p>
            ) : null}
            <div className="project-actions">
              <Button
                disabled={!canApprove || insufficient || expired}
                onClick={() =>
                  send('approve', { proposalId: current.proposalId })
                }
              >
                {current.replaces
                  ? 'Approve change and start'
                  : 'Approve and start'}
              </Button>
              <Button
                variant="secondary"
                onClick={() => send('save', { brief })}
              >
                Return to draft
              </Button>
            </div>
          </>
        )}
        {current?.status === 'proposal' && !changed && !current.source && (
          <Button variant="secondary" onClick={() => send('save', { brief })}>
            Return to draft
          </Button>
        )}
        {current?.backlogId && status !== 'ready' && !accepted && (
          <a href={'#' + current.backlogId}>View backlog</a>
        )}
        {current &&
          ['running', 'activating', 'authorized'].includes(current.status) && (
            <Button variant="secondary" onClick={() => send('pause')}>
              Pause and withdraw approval
            </Button>
          )}
        {!current && (
          <Button
            variant="quiet"
            onClick={() => {
              setOpen(false);
              setError('');
            }}
          >
            Cancel
          </Button>
        )}
        {!question && status !== 'proposal' && discard}
        {current &&
          (['paused', 'failed', 'accepted', 'ready', 'manual'].includes(
            current.status,
          ) ||
            (editable && current.replaces)) && (
            <details>
              <summary>Start a fresh brief</summary>
              <p>
                This closes the current plan. Previous branches and evidence
                stay in history. The new brief starts from the configured
                default branch, without unmerged work. Planning and delivery
                each need new approval.
              </p>
              <label>
                New project brief
                <textarea
                  rows={4}
                  maxLength={4000}
                  value={fresh}
                  onChange={(e) => setFresh(e.target.value)}
                />
              </label>
              <Button
                variant="secondary"
                disabled={!fresh.trim()}
                onClick={() => send('fresh', { brief: fresh })}
              >
                Close plan and save fresh brief
              </Button>
            </details>
          )}
        {current &&
          !['activating', 'authorized', 'running', 'verifying'].includes(
            current.status,
          ) && (
            <AlphaReview
              canRunApp={canRunApp}
              record={current}
              evidence={evidence}
              previous={previous}
            />
          )}
      </div>
    </>
  );
  return (
    <>
      <section
        className="owner-panel alpha-plan"
        data-status={status}
        id="alpha"
        aria-label="Alpha plan"
      >
        {accepted ? (
          <>
            <div className="section-heading">
              <h2>{current.plan?.summary ?? current.brief}</h2>
              <span className="alpha-accepted">Alpha accepted</span>
            </div>
            <p>
              {current.finalSha && current.finalRunId && (
                <>
                  <a href={'/runs/' + encodeURIComponent(current.finalRunId)}>
                    Revision {current.finalSha.slice(0, 10)}
                  </a>{' '}
                  ·{' '}
                </>
              )}
              {evidence && checkCount
                ? `${evidence.checks.filter((c) => c.passed).length} of ${checkCount} ${checkCount === 1 ? 'check' : 'checks'} passed`
                : 'Evidence unavailable'}{' '}
              · Merge and deployment remain separate.
            </p>
            <details
              onToggle={(event) => {
                if (event.currentTarget.open) setExpanded(true);
              }}
            >
              <summary>Preview, evidence and scope changes</summary>
              {expanded && <div className="alpha-details">{panel}</div>}
            </details>
          </>
        ) : (
          panel
        )}
      </section>
      {(!editable || (!feature.configured && current)) && start}
    </>
  );
}
