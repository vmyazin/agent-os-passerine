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
  children,
}: {
  question: string;
  options: readonly { title?: string; answer: string }[];
  maxLength: number;
  fieldLabel: string;
  submitLabel: string;
  pending: boolean;
  onAnswer: (answer: string) => void;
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
        if (!disabled) onAnswer(answer);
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
              ...(title && { description: answer }),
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
      <Button disabled={disabled} type="submit">
        {submitLabel}
      </Button>
      {children}
    </form>
  );
}
