'use client';

import { useState, type ReactNode } from 'react';
import { Button } from './button';
import { RadioGroup } from './radio-group';

export function ProjectAnswerForm({
  question,
  options,
  maxLength,
  fieldLabel,
  submitLabel,
  pending,
  onAnswer,
  continuation,
  children,
}: {
  question: string;
  options: readonly { title?: string; answer: string }[];
  maxLength: number;
  fieldLabel: string;
  submitLabel: string;
  pending: boolean;
  onAnswer: (answer: string) => void;
  continuation?: {
    label: string;
    available: boolean;
    disclosure: ReactNode;
    onContinue: (answer: string) => void;
  };
  children?: ReactNode;
}) {
  const [selection, setSelection] = useState('');
  const [draft, setDraft] = useState('');
  const custom = selection === 'custom' || !options.length;
  const answer = custom
    ? draft
    : selection
      ? (options[Number(selection)]?.answer ?? '')
      : '';
  const disabled = pending || !answer.trim() || answer.length > maxLength;

  return (
    <form
      className="project-answer"
      aria-busy={pending}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        if (continuation?.available) continuation.onContinue(answer);
        else onAnswer(answer);
      }}
    >
      {options.length > 0 && (
        <RadioGroup
          label={question}
          value={selection}
          onValueChange={setSelection}
          disabled={pending}
          options={[
            ...options.map(({ title, answer }, index) => ({
              value: String(index),
              label: title ?? answer,
              ...(title && {
                description: continuation ? answerPreview(answer) : answer,
              }),
              recommended: index === 0,
            })),
            { value: 'custom', label: 'Write my own answer' },
          ]}
        />
      )}
      {custom && (
        <label className="custom-answer">
          {fieldLabel}
          <textarea
            maxLength={maxLength}
            disabled={pending}
            onChange={(event) => setDraft(event.currentTarget.value)}
            required
            rows={3}
            value={draft}
          />
        </label>
      )}
      {continuation &&
        !custom &&
        answer &&
        answerPreview(answer) !== answer && (
          <details className="full-answer">
            <summary>Full answer</summary>
            <p>{answer}</p>
          </details>
        )}
      {continuation?.disclosure}
      <div className="project-actions">
        {continuation?.available && (
          <Button disabled={disabled} type="submit">
            {continuation.label}
          </Button>
        )}
        <Button
          variant={continuation?.available ? 'secondary' : 'primary'}
          disabled={disabled}
          type={continuation?.available ? 'button' : 'submit'}
          onClick={continuation?.available ? () => onAnswer(answer) : undefined}
        >
          {submitLabel}
        </Button>
      </div>
      {children}
    </form>
  );
}

// Prefer the example line in new answers. Older planners supplied paragraphs.
function answerPreview(answer: string) {
  const line = answer.split('\n')[0]!;
  if (line.length <= 116) return line;
  const sentence = line.match(/^.{12,115}?[.!?](?=\s)/u)?.[0];
  return sentence ?? line.slice(0, 112).replace(/\s+\S*$/u, '') + '…';
}
