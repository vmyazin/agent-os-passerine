'use client';
import { useState, type ReactNode } from 'react';
import type { AlphaRecord } from '@agentos/core';
import type { PlanningOptions } from '../application/alpha-agent';
import type { PlanningTurn } from '../application/alpha-planning';
import { Button } from './button';
import { ChevronRightIcon } from './icons';
import { ProjectAnswerForm } from './project-answer-form';
import { ProposalHeader } from './proposal-document';

export function BriefOrigin({
  record,
  agentLabel,
}: {
  record: AlphaRecord | null;
  agentLabel: string;
}) {
  const origin = record?.briefOrigin;
  if (!origin) return null;
  const { paths, sha, edited } = origin;
  return (
    <details className="proposal-context">
      <summary>
        Drafted by {agentLabel.split(' · ')[0]} from {paths.length}{' '}
        {paths.length === 1 ? 'file' : 'files'} at {sha.slice(0, 10)}
        {edited && ' · Edited by you'}
      </summary>
      {paths.map((path) => (
        <div key={path}>
          <code>{path}</code>
        </div>
      ))}
    </details>
  );
}

export function ConversationHistory({
  record,
  latest,
}: {
  record: AlphaRecord | null;
  latest?: PlanningTurn | undefined;
}) {
  const brief = latest?.kind === 'brief' ? latest.text : record?.brief;
  const answers = record?.answers ?? [];
  const messages = [
    ...(brief ? [{ question: '', answer: brief }] : []),
    ...answers,
    ...(latest && latest.kind !== 'brief'
      ? [{ question: record?.question?.question ?? '', answer: latest.text }]
      : []),
  ];
  const rows = messages.map(({ question, answer }, i) => (
    <div key={i}>
      {question && <p>{question}</p>}
      <p className="planning-user">
        <strong>You</strong>
        {answer}
      </p>
    </div>
  ));
  // Keep the latest exchange in view without dropping context or truncating a saved answer.
  const collapse =
    rows.length > 2 || (rows.length > 1 && (brief?.length ?? 0) > 280);
  return (
    <div className="planning-history">
      {collapse ? (
        <>
          <details>
            <summary>Earlier messages</summary>
            <div className="planning-history">{rows.slice(0, -1)}</div>
          </details>
          {rows.at(-1)}
        </>
      ) : (
        rows
      )}
    </div>
  );
}

export function PlanningConversation({
  record,
  planning,
  agent,
  plannerLabel,
  originLabel,
  ready,
  choose,
  brief,
  setBrief,
  revising,
  setRevising,
  onContinue,
  save,
  saveAnswer,
  generate,
  discard,
  extract,
}: {
  record: AlphaRecord | null;
  planning: PlanningOptions;
  agent: PlanningOptions['agents'][number] | undefined;
  plannerLabel: string;
  originLabel: string;
  ready: boolean;
  choose: (id: string) => void;
  brief: string;
  setBrief: (text: string) => void;
  revising: boolean;
  setRevising: (show: boolean) => void;
  onContinue: (() => void) | undefined;
  save: () => void;
  saveAnswer: (answer: string) => void;
  generate: (turn?: PlanningTurn) => void;
  discard: ReactNode;
  extract?: (() => void) | undefined;
}) {
  const [feedback, setFeedback] = useState('');
  const [decision, setDecision] = useState<number>();
  const [editing, setEditing] = useState(false);
  const question = record?.status === 'question' ? record.question : null;
  const proposal = record?.status === 'proposal';
  // A repository draft that ended early left no conversation to resume.
  const undrafted = record?.status === 'drafting';
  const retry =
    !undrafted && (!!record?.message || record?.status === 'planning');
  const changed = brief.trim() !== record?.brief;
  const switched =
    record?.plannerModelId &&
    agent &&
    record.plannerModelId !== agent.request.modelId;
  const suffix = agent ? ' with ' + agent.name : '';
  const picker = planning.choose && planning.agents.length > 0 && (
    <div className="proposal-picker">
      <label htmlFor="proposal-agent">Proposal agent</label>
      <a href="/settings#connections">Manage connections</a>
      <select
        id="proposal-agent"
        disabled={!ready}
        value={agent?.request.modelId ?? ''}
        onChange={(e) => choose(e.target.value)}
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
  );
  const disclosure = (
    <div className="proposal-context">
      {picker}
      {switched && (
        <p role="status">
          <strong>Agent changed.</strong> Sending will share the conversation
          with {agent.name}. <a href="/settings#connections">Check selection</a>
        </p>
      )}
      {agent?.available ? (
        <>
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
            {agent.request.mode === 'brief' && ' Planning only.'}
          </p>
          <details>
            <summary>What gets shared?</summary>
            <p>
              Your brief, answers, project memory with accepted insights, and
              any previous proposal, scope and change request.
              {agent.request.mode === 'project'
                ? ' The agent also receives the committed index.html and approved test command.'
                : ' No repository files are sent or tests run.'}
            </p>
          </details>
        </>
      ) : (
        !picker && (
          <p>
            {agent && agent.name + ' is unavailable. '}
            <a href="/settings#connections">Connect an agent in Settings</a> to
            generate a proposal.
          </p>
        )
      )}
    </div>
  );
  const history = <ConversationHistory record={record} />;
  const origin = <BriefOrigin record={record} agentLabel={originLabel} />;
  const resumed = !!record?.answers.length || retry;
  const details = record && (
    <details className="alpha-context">
      <summary>
        <ChevronRightIcon />
        {proposal ? 'Project brief and planning details' : 'Planning details'}
      </summary>
      <div className="alpha-details">
        {proposal && history}
        {(proposal || question || resumed) && origin}
        <small>
          {record.calls} planning request{record.calls === 1 ? '' : 's'}
          {record.usage &&
            ' · Last reported usage ' +
              record.usage.inputTokens +
              ' input and ' +
              record.usage.outputTokens +
              ' output tokens'}
        </small>
        {record.source && <code>{record.source.sha}</code>}
        {discard}
      </div>
    </details>
  );
  if (proposal)
    return (
      <>
        <ProposalHeader
          record={record}
          plannerLabel={plannerLabel}
          preview={planning.preview}
          onContinue={revising ? undefined : onContinue}
          onRevise={(index) => {
            setDecision(index);
            setFeedback(
              index === undefined ? '' : record.answers[index]!.answer,
            );
            setRevising(true);
          }}
        />
        {revising && (
          <div className="planning-composer">
            <label>
              {decision === undefined
                ? 'What should change?'
                : record.answers[decision]!.question}
              <textarea
                autoFocus
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                rows={3}
                maxLength={1000}
              />
            </label>
            {disclosure}
            <div className="project-actions">
              <Button
                disabled={!feedback.trim() || !agent?.available}
                onClick={() =>
                  generate({
                    kind: 'revision',
                    text: feedback,
                    ...(decision === undefined ? {} : { decision }),
                  })
                }
              >
                Revise{suffix}
              </Button>
              <Button variant="quiet" onClick={() => setRevising(false)}>
                Cancel
              </Button>
            </div>
          </div>
        )}
        {details}
      </>
    );
  if (question)
    return (
      <div className="alpha-question">
        {history}
        <div>
          <h3>{question.question}</h3>
          <details>
            <summary>Why this matters</summary>
            <p>{question.impact}</p>
          </details>
        </div>
        <ProjectAnswerForm
          question={question.question}
          options={
            'options' in question
              ? question.options
              : [{ answer: question.suggestion }]
          }
          fieldLabel="Your answer"
          maxLength={1000}
          submitLabel="Save for later"
          pending={!ready}
          onAnswer={saveAnswer}
          continuation={{
            available: !!agent?.available,
            label: 'Continue' + suffix,
            disclosure,
            onContinue: (text) => generate({ kind: 'answer', text }),
          }}
        />
        {details}
      </div>
    );
  const interrupted = record?.status === 'planning';
  const action = switched
    ? 'Send conversation'
    : retry && !changed
      ? 'Retry'
      : record?.answers.length && !(record.replaces && !record.plannerModelId)
        ? 'Continue'
        : 'Generate proposal';
  return (
    <div className="planning-composer">
      {resumed && history}
      {resumed && !interrupted && !editing && (
        <Button size="sm" variant="quiet" onClick={() => setEditing(true)}>
          Edit brief
        </Button>
      )}
      {!resumed && origin}
      {(!resumed || editing) && (
        <label>
          Project brief
          <textarea
            rows={record?.briefOrigin ? 9 : 4}
            maxLength={4000}
            value={brief}
            onChange={(e) => setBrief(e.target.value)}
            placeholder="Who is this for? What should they be able to do? What can wait?"
          />
        </label>
      )}
      {extract && agent ? (
        <div className="proposal-context">
          {picker}
          <p>
            Send excerpts of committed docs and code to {agent.name} for an
            editable brief.{' '}
            {agent.request.billing === 'metered'
              ? 'One API request, billed by token.'
              : 'Uses one subscription request.'}
          </p>
          <Button disabled={!ready} variant="secondary" onClick={extract}>
            Draft from repository
          </Button>
        </div>
      ) : (
        disclosure
      )}
      <div className="project-actions">
        <Button
          disabled={!ready || !brief.trim() || !agent?.available}
          onClick={() =>
            generate(changed ? { kind: 'brief', text: brief } : undefined)
          }
        >
          {action}
          {suffix}
        </Button>
        {changed && (
          <Button variant="secondary" disabled={!brief.trim()} onClick={save}>
            Save draft
          </Button>
        )}
        {editing && (
          <Button
            variant="quiet"
            onClick={() => {
              setBrief(record!.brief);
              setEditing(false);
            }}
          >
            Cancel edit
          </Button>
        )}
      </div>
      {resumed || record?.calls ? details : discard}
    </div>
  );
}
