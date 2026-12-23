'use client';

import { useEffect, useRef, useState } from 'react';

import type {
  InboxApprovalItem,
  InboxDigest,
  InboxProjection,
  RunNotificationProjection,
} from '../application/control-plane-service';
import {
  approvalScopeLabel,
  createInboxConversation,
  createInboxItems,
  formatRelativeTime,
  formatSpend,
  type InboxItem,
  inboxItemChip,
  inboxItemForRun,
  inboxItemPreview,
  inboxItemProjectName,
  inboxItemRunId,
  inboxItemSender,
  inboxItemSubject,
  notificationSucceeded,
  splitInboxItems,
} from './inbox-view-model';
import { ApprovalActions, ReplyForm } from './mutation-forms';
import { subscribeToInboxAttentionChanged } from './inbox-count-client';
import { formatDisplayDateTime } from './format-timestamp';

const formatReceived = (value: string, timeZone: string) =>
  formatDisplayDateTime(value, timeZone);

function RequestMarker({ item }: { readonly item: InboxItem }) {
  const glyph =
    item.kind === 'approval'
      ? 'A'
      : item.kind === 'question'
        ? '?'
        : notificationSucceeded(item.notification)
          ? '✓'
          : '!';
  return (
    <span
      aria-hidden="true"
      className={`inbox-marker inbox-marker-${item.kind}`}
    >
      {glyph}
    </span>
  );
}

function StatusChip({ item }: { readonly item: InboxItem }) {
  const chip = inboxItemChip(item);
  return (
    <span className={`inbox-chip inbox-chip-${chip.tone}`}>{chip.label}</span>
  );
}

function ApprovalScopeSummary({
  approval,
}: {
  readonly approval: InboxApprovalItem;
}) {
  const summary = approval.summary;
  const requirements = new Set(
    summary?.requirements?.map((text) => text.trim()).filter(Boolean),
  );
  const criteria = new Set(
    summary?.criteria
      ?.map((c) => c.description.trim())
      .filter((text) => text && !requirements.has(text)),
  );
  if (!requirements.size && !criteria.size && !summary?.acceptanceTests?.length)
    return <p className="inbox-message-copy">{approvalScopeLabel(approval)}</p>;
  return (
    <div className="inbox-message-copy approval-scope">
      {requirements.size > 0 && (
        <div>
          <strong>Requirements</strong>
          <ul>
            {[...requirements].map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      {criteria.size > 0 && (
        <div>
          <strong>Success criteria</strong>
          <ul>
            {[...criteria].map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        </div>
      )}
      {!!summary?.acceptanceTests?.length && (
        <details className="inbox-evidence">
          <summary>Inspect acceptance tests</summary>
          {summary.acceptanceTests.map((file) => (
            <div className="inbox-acceptance-test" key={file.path}>
              <p>
                <code>{file.path}</code>
              </p>
              <pre className="inbox-acceptance-test-body">{file.content}</pre>
            </div>
          ))}
        </details>
      )}
    </div>
  );
}

function ApprovalMessage({
  approval,
  timeZone,
}: {
  approval: InboxApprovalItem;
  timeZone: string;
}) {
  const summary = approval.summary;
  const decided = approval.status !== 'pending';
  return (
    <>
      {decided ? (
        <div className="inbox-message-copy">
          <p>
            {approval.decision === 'approved' ? (
              <>
                You approved this scope
                {approval.consumedAt === undefined ? (
                  ''
                ) : (
                  <>
                    {' '}
                    on{' '}
                    <time dateTime={approval.consumedAt}>
                      {formatReceived(approval.consumedAt, timeZone)}
                    </time>
                  </>
                )}
                . The run continued into implementation.
              </>
            ) : approval.decision === 'rejected' ? (
              <>
                You rejected this scope
                {approval.consumedAt === undefined ? (
                  ''
                ) : (
                  <>
                    {' '}
                    on{' '}
                    <time dateTime={approval.consumedAt}>
                      {formatReceived(approval.consumedAt, timeZone)}
                    </time>
                  </>
                )}
                . The run ended without making changes.
              </>
            ) : (
              'This request expired before a decision was made.'
            )}
          </p>
          {!summary && <p>{approvalScopeLabel(approval)}</p>}
        </div>
      ) : (
        <ApprovalScopeSummary approval={approval} />
      )}
      {decided && summary !== undefined ? (
        <details className="inbox-evidence inbox-scope-details">
          <summary>Scope details</summary>
          <ApprovalScopeSummary approval={approval} />
        </details>
      ) : null}
      <details className="inbox-evidence">
        <summary>Review request details</summary>
        <dl>
          <div>
            <dt>Scope hash</dt>
            <dd>
              <code>{approval.scopeHash}</code>
            </dd>
          </div>
          {decided && (
            <div>
              <dt>Expires</dt>
              <dd>
                <time dateTime={approval.expiresAt}>
                  {formatReceived(approval.expiresAt, timeZone)}
                </time>
              </dd>
            </div>
          )}
        </dl>
      </details>
      {decided ? null : (
        <div className="approval-decision">
          {approval.scopePreview === 'feature-spec-and-dod' && (
            <p>Approving starts implementation. Rejecting ends the run.</p>
          )}
          <small>
            Expires{' '}
            <time dateTime={approval.expiresAt}>
              {formatReceived(approval.expiresAt, timeZone)}
            </time>
          </small>
          <ApprovalActions
            approvalId={approval.id}
            scopeHash={approval.scopeHash}
          />
        </div>
      )}
    </>
  );
}

function QuestionMessage({
  message,
  timeZone,
}: {
  message: InboxProjection;
  timeZone: string;
}) {
  const conversation = createInboxConversation(message);
  if (message.status === 'pending') {
    // The first line already appears in the subject above the form.
    const [question, ...context] = conversation[0]?.lines ?? [];
    return (
      <>
        {context.length > 0 && (
          <div className="inbox-message-copy">
            {context.map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        )}
        <ReplyForm
          key={message.id}
          messageId={message.id}
          question={question ?? 'Your reply'}
          options={message.body.options ?? []}
        />
      </>
    );
  }
  return (
    <div className="inbox-thread">
      {conversation.map((entry) => (
        <section
          aria-label={
            entry.author === 'operator' ? 'Sent reply' : 'Agent message'
          }
          className={`inbox-thread-entry inbox-thread-${entry.author}`}
          key={`${entry.author}:${entry.at}`}
        >
          <header className="inbox-thread-header">
            <strong>{entry.author === 'operator' ? 'You' : 'Agent OS'}</strong>
            <span>
              {entry.author === 'operator' ? (
                <span className="inbox-sent-label">Sent</span>
              ) : null}
              <time dateTime={entry.at}>
                {formatReceived(entry.at, timeZone)}
              </time>
            </span>
          </header>
          <div className="inbox-message-copy">
            {entry.lines.length === 0 ? (
              <p>
                {entry.author === 'operator'
                  ? 'Reply content unavailable.'
                  : 'The agent requested your input.'}
              </p>
            ) : (
              entry.lines.map((line) => <p key={line}>{line}</p>)
            )}
            {entry.author === 'agent' &&
            message.body.options &&
            message.body.options.length > 0 ? (
              <div className="inbox-options">
                <h3>Suggested options</h3>
                <ul>
                  {message.body.options.map((option) => (
                    <li key={option}>{option}</li>
                  ))}
                </ul>
              </div>
            ) : null}
          </div>
        </section>
      ))}
    </div>
  );
}

function NotificationMessage({
  notification,
}: {
  readonly notification: RunNotificationProjection;
}) {
  const succeeded = notificationSucceeded(notification);
  const outcome = notification.outcome;
  return (
    <div className="inbox-message-copy">
      <p>
        {succeeded
          ? 'The run finished successfully.'
          : (notification.reason ?? 'The run reached a final state.')}
      </p>
      {outcome?.draftPullRequestUrl !== undefined ? (
        <p>
          Review the{' '}
          <a
            href={outcome.draftPullRequestUrl}
            rel="noreferrer"
            target="_blank"
          >
            draft pull request
          </a>
          .
        </p>
      ) : null}
      {outcome?.localBranch !== undefined ? (
        <p>
          The changes are on local branch <code>{outcome.localBranch}</code>
          {outcome.localRepositoryUrl === undefined ? (
            '.'
          ) : (
            <>
              {' '}
              in <code>{outcome.localRepositoryUrl}</code>.
            </>
          )}
        </p>
      ) : null}
      {notification.totalCostUsd === undefined ? null : (
        <p>Total spend: {formatSpend(notification.totalCostUsd)}.</p>
      )}
      <p>
        <a href={`/runs/${notification.runId}`}>Open the full run</a> for steps,
        timeline, and evidence.
      </p>
    </div>
  );
}

function QueueSection({
  items,
  now,
  onSelect,
  selectedKey,
  timeZone,
  title,
}: {
  readonly items: readonly InboxItem[];
  readonly now: string;
  readonly onSelect: (key: string) => void;
  readonly selectedKey: string;
  readonly timeZone: string;
  readonly title: string;
}) {
  if (items.length === 0) return null;
  return (
    <section aria-label={title} className="inbox-queue-section">
      <h2 className="inbox-queue-heading">{title}</h2>
      <ol>
        {items.map((item) => {
          const project = inboxItemProjectName(item);
          return (
            <li key={item.key}>
              <button
                aria-pressed={item.key === selectedKey}
                className="inbox-row"
                onClick={() => onSelect(item.key)}
                type="button"
              >
                <RequestMarker item={item} />
                <span className="inbox-row-content">
                  <span className="inbox-row-meta">
                    <span>{inboxItemSender(item)}</span>
                    <time dateTime={item.createdAt}>
                      {formatRelativeTime(now, item.createdAt, timeZone)}
                    </time>
                  </span>
                  <strong>{inboxItemSubject(item)}</strong>
                  <span className="inbox-row-preview">
                    {inboxItemPreview(item)}
                  </span>
                  <span className="inbox-row-run">
                    <StatusChip item={item} />
                    {project ?? `Run ${inboxItemRunId(item)}`}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

export function InboxView({
  digest,
  initialRunId,
  now,
  timeZone,
}: {
  readonly digest: InboxDigest;
  readonly initialRunId?: string;
  readonly now: string;
  readonly timeZone: string;
}) {
  const items = createInboxItems(
    digest.approvals,
    digest.messages,
    digest.notifications,
  );
  const { attention, history } = splitInboxItems(items);
  const linkedItem =
    initialRunId === undefined
      ? undefined
      : inboxItemForRun(items, initialRunId);
  const [reading, setReading] = useState(!!linkedItem);
  const back = useRef<HTMLButtonElement>(null);
  const queue = useRef<HTMLElement>(null);
  function select(key: string) {
    setSelectedKey(key);
    setReading(true);
    requestAnimationFrame(() => back.current?.focus());
  }
  function showQueue() {
    setReading(false);
    requestAnimationFrame(() =>
      queue.current
        ?.querySelector<HTMLButtonElement>('[aria-pressed="true"]')
        ?.focus(),
    );
  }
  const [selectedKey, setSelectedKey] = useState(
    (linkedItem ?? attention[0] ?? items[0])?.key,
  );
  useEffect(
    () =>
      subscribeToInboxAttentionChanged((detail) => {
        if (
          detail?.advanceSelection !== true ||
          detail.resolvedKey !== selectedKey
        )
          return;
        const next = attention.find((item) => item.key !== detail.resolvedKey);
        if (next !== undefined) setSelectedKey(next.key);
      }),
    [attention, selectedKey],
  );
  const selected =
    items.find((item) => item.key === selectedKey) ?? attention[0] ?? items[0]!;
  const selectedKindLabel =
    selected.kind === 'approval'
      ? 'Approval'
      : selected.kind === 'question'
        ? 'Question'
        : 'Notification';

  return (
    <section className="mailbox" aria-label="Inbox mailbox">
      <div className="mailbox-layout" data-reading={reading}>
        <aside ref={queue} className="inbox-queue" aria-label="Agent requests">
          <QueueSection
            items={attention}
            now={now}
            onSelect={select}
            selectedKey={selected.key}
            timeZone={timeZone}
            title="Needs you"
          />
          <QueueSection
            items={history}
            now={now}
            onSelect={select}
            selectedKey={selected.key}
            timeZone={timeZone}
            title={attention.length > 0 ? 'Everything else' : 'History'}
          />
        </aside>

        <article className="inbox-reading-pane" aria-label="Selected request">
          <button
            type="button"
            ref={back}
            className="inbox-back"
            onClick={showQueue}
          >
            ← Back to list
          </button>
          <header className="inbox-message-header">
            <div className="inbox-correspondent">
              <RequestMarker item={selected} />
              <div>
                <span>{inboxItemSender(selected)}</span>
                <small>
                  {inboxItemProjectName(selected) ??
                    `Run ${inboxItemRunId(selected)}`}
                </small>
              </div>
            </div>
            <time dateTime={selected.createdAt}>
              {formatReceived(selected.createdAt, timeZone)}
            </time>
          </header>
          <div className="inbox-message-subject">
            <span>
              {selectedKindLabel}
              <StatusChip item={selected} />
            </span>
            <h2>{inboxItemSubject(selected)}</h2>
          </div>
          <div className="inbox-message-content" key={selected.key}>
            {selected.kind === 'approval' ? (
              <ApprovalMessage
                approval={selected.approval}
                timeZone={timeZone}
              />
            ) : selected.kind === 'question' ? (
              <QuestionMessage message={selected.message} timeZone={timeZone} />
            ) : (
              <NotificationMessage notification={selected.notification} />
            )}
          </div>
        </article>
      </div>
    </section>
  );
}
