'use client';
import type { AlphaRecord, AlphaPlan } from '@agentos/core';
import { useState } from 'react';
import { Button } from './button';
import { CopyIcon, FileTextIcon } from './icons';

function planTitle(plan: AlphaPlan) {
  const title =
    plan.milestones.length === 1 ? plan.milestones[0]!.title : plan.summary;
  return title.length <= 90 ? title : 'Proposed scope';
}

export function proposalText(record: AlphaRecord, agent: string) {
  const plan = record.plan!;
  return [
    planTitle(plan),
    'Planned with ' + agent + (record.source ? '' : ' · Review only'),
    '',
    plan.summary,
    '',
    'Project brief',
    record.brief,
    ...(record.reason ? ['Change requested', record.reason] : []),
    ...record.answers.flatMap((a) => ['', a.question, a.answer]),
    '',
    'Assumptions',
    ...plan.assumptions.map((s) => '• ' + s),
    '',
    'Out of scope',
    ...plan.exclusions.map((s) => '• ' + s),
    ...plan.milestones.flatMap((m) => [
      '',
      m.title,
      ...plan.journeys
        .filter((j) => m.journeyIds.includes(j.id))
        .flatMap((j) => [
          '',
          j.outcome,
          j.sample,
          ...(j.manual
            ? [j.manual.procedure, 'Expected ' + j.manual.expected]
            : j.steps.map((s) =>
                s.action === 'click'
                  ? 'Click ' + s.label
                  : s.action === 'fill'
                    ? 'Enter ' + s.value + ' in ' + s.label
                    : 'Expect ' + s.label + ' to show ' + s.value,
              )),
        ]),
    ]),
    '',
    'Ordered tasks',
    ...plan.tasks.flatMap((t, i) => [
      '',
      i + 1 + '. ' + t.title,
      t.description,
      t.path + ' must contain ' + t.contains,
      ...(t.after.length
        ? [
            'After ' +
              t.after
                .map((id) => plan.tasks.find((other) => other.id === id)?.title)
                .join(', '),
          ]
        : []),
    ]),
  ].join('\n');
}

function download(record: AlphaRecord, label: string) {
  const url = URL.createObjectURL(
    new Blob([proposalText(record, label)], {
      type: 'text/plain;charset=utf-8',
    }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'proposal-' + record.projectId + '.txt';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ProposalHeader({
  record,
  plannerLabel,
  preview,
  onRevise,
}: {
  record: AlphaRecord;
  plannerLabel: string;
  preview: boolean;
  onRevise: () => void;
}) {
  const plan = record.plan!;
  const [copy, setCopy] = useState('');
  const title = planTitle(plan);
  const decision = record.answers.at(-1);
  async function copyProposal() {
    try {
      await navigator.clipboard.writeText(proposalText(record, plannerLabel));
      setCopy('Proposal copied.');
    } catch {
      setCopy('Copy failed. Download the text file instead.');
    }
  }
  return (
    <div className="proposal-header">
      <div className="proposal-meta">
        <span>Planned with {plannerLabel}</span>
        {!record.source && <strong>Review only</strong>}
        {preview && (
          <span>Download before restarting. This preview resets.</span>
        )}
      </div>
      <h3>{title}</h3>
      {title !== plan.summary && (
        <p className="proposal-outcome">{plan.summary}</p>
      )}
      <div className="proposal-tools">
        <strong>
          {plan.tasks.length} {plan.tasks.length === 1 ? 'task' : 'tasks'} ·{' '}
          {plan.journeys.length}{' '}
          {plan.journeys.length === 1 ? 'check' : 'checks'}
        </strong>
        <div className="project-actions">
          <Button
            variant="secondary"
            size="sm"
            icon={FileTextIcon}
            onClick={() => download(record, plannerLabel)}
          >
            Download
          </Button>
          <Button
            variant="quiet"
            size="sm"
            icon={CopyIcon}
            onClick={() => void copyProposal()}
          >
            Copy proposal
          </Button>
          <Button
            variant={record.source ? 'secondary' : 'primary'}
            size="sm"
            onClick={onRevise}
          >
            Revise
          </Button>
        </div>
      </div>
      {copy && <small role="status">{copy}</small>}
      {decision && (
        <div className="proposal-decision">
          <strong>Your latest decision</strong>
          <p>{decision.answer}</p>
        </div>
      )}
    </div>
  );
}

export function ProposalScope({ plan }: { plan: AlphaPlan }) {
  const sketch = plan.assumptions.find((a) => /^Layout:\s*\S/i.test(a));
  const assumptions = plan.assumptions.filter((a) => a !== sketch);
  return (
    <>
      {sketch && (
        <div className="proposal-sketch">
          <strong>Layout</strong>
          <pre>{sketch.slice(7).trim()}</pre>
        </div>
      )}
      <div className="proposal-scope">
        {(
          [
            ['Assumptions', assumptions],
            ['Out of scope', plan.exclusions],
          ] as const
        ).map(([heading, items]) => (
          <details key={heading}>
            <summary>
              {heading} ({items.length})
            </summary>
            {items.length ? (
              <ul>
                {items.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            ) : (
              <p>None</p>
            )}
          </details>
        ))}
      </div>
    </>
  );
}
