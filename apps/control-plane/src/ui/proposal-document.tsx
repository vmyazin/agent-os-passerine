'use client';
import type { AlphaRecord, AlphaPlan } from '@agentos/core';
import { useState } from 'react';
import { Button } from './button';
import { CopyIcon, FileTextIcon } from './icons';

function planTitle(plan: AlphaPlan) {
  const title =
    plan.milestones.length === 1 ? plan.milestones[0]!.title : plan.summary;
  return title.length <= 90 ? title : 'What we’re building';
}

export function proposalText(record: AlphaRecord, agent: string) {
  const plan = record.plan!;
  return [
    planTitle(plan),
    !record.plannerModelId && !record.calls
      ? 'Restored proposal'
      : 'Planned with ' + agent,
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

export function downloadProposal(record: AlphaRecord, label?: string) {
  const { brief, answers, plan } = record;
  const url = URL.createObjectURL(
    new Blob(
      [
        label
          ? proposalText(record, label)
          : JSON.stringify({
              format: 'passerine-plan-v1',
              brief,
              answers,
              plan,
            }),
      ],
      { type: label ? 'text/plain;charset=utf-8' : 'application/json' },
    ),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'proposal-' + record.projectId + (label ? '.txt' : '.json');
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ProposalHeader({
  record,
  plannerLabel,
  preview,
  onRevise,
  onContinue,
}: {
  record: AlphaRecord;
  plannerLabel: string;
  preview: boolean;
  onRevise: (index?: number) => void;
  onContinue: (() => void) | undefined;
}) {
  const plan = record.plan!;
  const [copy, setCopy] = useState('');
  const title = planTitle(plan);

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
        <span>
          {!record.plannerModelId && !record.calls
            ? 'Restored proposal'
            : 'Planned with ' + plannerLabel}
        </span>
        {preview && (
          <span>Temporary preview · Save your plan before restarting</span>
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
          <details className="proposal-export">
            <summary>Export</summary>
            <div className="project-actions">
              <Button
                variant="quiet"
                size="sm"
                icon={FileTextIcon}
                onClick={() => downloadProposal(record, plannerLabel)}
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
                variant="quiet"
                size="sm"
                onClick={() => downloadProposal(record)}
              >
                Save plan file
              </Button>
            </div>
          </details>
          <Button variant="secondary" onClick={() => onRevise()}>
            Revise plan
          </Button>
          {onContinue && (
            <Button onClick={onContinue}>Continue to build</Button>
          )}
        </div>
      </div>
      {copy && <small role="status">{copy}</small>}
      {!!record.answers.length && (
        <div className="proposal-decision">
          <strong>Your decisions</strong>
          {record.answers.map(({ answer }, i) => (
            <div key={i}>
              <p>{answer}</p>
              <Button
                variant="quiet"
                size="sm"
                onClick={() => onRevise(i)}
                aria-label={'Edit decision ' + (i + 1)}
              >
                Edit
              </Button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function ProposalScope({ plan }: { plan: AlphaPlan }) {
  const sketch = plan.assumptions.find((a) => /^Layout:\s*\S/i.test(a));
  const assumptions = plan.assumptions.filter((a) => a !== sketch);
  const groups = (
    [
      ['Assumptions', assumptions],
      ['Out of scope', plan.exclusions],
    ] as const
  ).filter(([, items]) => items.length);
  return (
    <>
      {sketch && (
        <div className="proposal-sketch">
          <strong>Layout</strong>
          <pre>{sketch.slice(7).trim()}</pre>
        </div>
      )}
      {groups.length > 0 && (
        <div className="proposal-scope">
          {groups.map(([heading, items]) => (
            <details key={heading}>
              <summary>
                {heading} ({items.length})
              </summary>
              <ul>
                {items.map((item, i) => (
                  <li key={i}>{item}</li>
                ))}
              </ul>
            </details>
          ))}
        </div>
      )}
    </>
  );
}
