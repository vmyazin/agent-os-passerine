'use client';
import { StartRunForm } from './start-run-form';
import {
  type ComponentProps,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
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
import { useRouter } from 'next/navigation';
import {
  ConversationHistory,
  PlanningConversation,
} from './planning-conversation';
import { ProposalScope } from './proposal-document';
import type { PlanningTurn } from '../application/alpha-planning';

const subscribe = () => () => {};
export function PlanDetails({
  plan,
  reviewOnly,
  summaryShown,
}: {
  plan: AlphaPlan;
  summaryShown?: boolean;
  reviewOnly?: boolean;
}) {
  return (
    <div className="alpha-details">
      {!summaryShown && <h3>{plan.summary}</h3>}
      <ProposalScope plan={plan} />
      {plan.milestones.map((m, i) => (
        <div key={m.id} className="alpha-mile">
          {plan.milestones.length > 1 && (
            <p className="eyebrow">Milestone {i + 1}</p>
          )}
          {(!summaryShown ||
            plan.milestones.length > 1 ||
            m.title.length > 90) &&
            m.title !== plan.summary && <h3>{m.title}</h3>}
          {plan.journeys
            .filter((j) => m.journeyIds.includes(j.id))
            .map((j) => (
              <div key={j.id}>
                <strong>{j.outcome}</strong>
                <p>Try it with {j.sample}</p>
                {j.manual ? (
                  <details>
                    <summary>Manual check</summary>
                    <p>
                      {j.manual.procedure} → {j.manual.expected}
                    </p>
                  </details>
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

  const router = useRouter();
  const sending = useRef(false);
  const [revising, setRevising] = useState(false);
  const [latest, setLatest] = useState<PlanningTurn>();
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
  async function send(
    action: keyof typeof pendingActions,
    extra: object = {},
    turn?: PlanningTurn,
  ) {
    if (sending.current) return;
    sending.current = true;
    setLatest(turn);
    const [title, detail, stage] = pendingActions[action];
    setBusy({
      title:
        action === 'generate' && agent
          ? agent.name +
            (current?.plan
              ? ' is revising the proposal'
              : ' is preparing a proposal')
          : title,
      detail:
        action === 'generate'
          ? 'You can leave this page and return to the conversation.'
          : detail,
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
          ...(turn ? { turn } : {}),
        }),
      });
      if (!response.ok) {
        setError(
          (await response.json()).error?.message ?? 'The action was refused.',
        );
      } else {
        notifyAlphaChange();
        if (['generate', 'save', 'answer'].includes(action)) router.refresh();
        else location.reload();
        return;
      }
    } catch {
      setError(
        'Connection lost. Refresh to check whether your message was saved before trying again.',
      );
    }
    sending.current = false;
    setBusy(null);
    setLatest(undefined);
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
  const planningStage = editable || status === 'planning';
  const waiting = planningStage && !!display?.active;
  const discard = editable && current && !current.replaces && (
    <Button variant="quiet" onClick={() => send('discard')}>
      Discard draft
    </Button>
  );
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
      {planningStage ? (
        <PlanningConversation
          record={current}
          planning={planning}
          agent={agent}
          ready={ready}
          plannerLabel={plannerLabel}
          choose={setChoice}
          brief={brief}
          setBrief={setBrief}
          revising={revising}
          setRevising={setRevising}
          save={() => void send('save', { brief })}
          saveAnswer={(answer) => void send('answer', { answer })}
          generate={(turn) =>
            agent && void send('generate', agent.request, turn)
          }
          discard={discard}
        />
      ) : (
        <ConversationHistory record={current} />
      )}
      {planningStage && status !== 'proposal' && current?.plan && (
        <details>
          <summary>Previous proposal</summary>
          <PlanDetails plan={current.plan} reviewOnly />
        </details>
      )}
      {!changed &&
        current?.plan &&
        (!planningStage || status === 'proposal') && (
          <>
            <PlanDetails
              plan={current.plan}
              summaryShown={status === 'proposal'}
              reviewOnly={!current.source}
            />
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
                      {current.source.subscription.minutesPerAttempt}{' '}
                      min/attempt ·{' '}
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
            ) : null}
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
    ((planningStage &&
      !waiting &&
      (!display?.attention ||
        status === 'question' ||
        status === 'proposal')) ||
      (status === 'ready' && evidence));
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
          {display && !(compact && display.stage === 0) && (
            <AlphaProgress progress={display} stagesOnly={!!compact} />
          )}
        </>
      )}
      {waiting && <ConversationHistory record={current} latest={latest} />}
      {error && <p role="alert">{error}</p>}
      <div
        className="alpha-details"
        hidden={waiting}
        inert={!ready || !!busy || waiting}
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
        {current?.status === 'proposal' &&
          !changed &&
          !revising &&
          current.source && (
            <>
              <p>
                Approval starts these tasks in order. A failed attempt or
                changed permissions stops work. You decide when to merge.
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
        {status === 'proposal' &&
          !current?.source &&
          !revising &&
          !planning.preview && (
            <details>
              <summary>How can I build this?</summary>
              <p>
                Choose a connected subscription and{' '}
                <a href={'/setup?projectId=' + encodeURIComponent(projectId)}>
                  verify the local project
                </a>
                . Generate a new proposal to review before starting work.
              </p>
              <Button
                variant="secondary"
                onClick={() => send('save', { brief })}
              >
                Return to draft
              </Button>
            </details>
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
        data-revision={record?.revision ?? 0}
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
      {!planningStage && start}
    </>
  );
}
