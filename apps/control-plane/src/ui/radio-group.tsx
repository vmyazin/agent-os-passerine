'use client';

import { useId } from 'react';
import * as RadioGroupPrimitive from '@radix-ui/react-radio-group';

export function RadioGroup({
  disabled = false,
  label,
  options,
  value,
  onValueChange,
}: {
  readonly disabled?: boolean;
  readonly label: string;
  readonly options: readonly {
    readonly value: string;
    readonly label: string;
    readonly description?: string;
    readonly recommended?: boolean;
  }[];
  readonly value: string;
  readonly onValueChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <RadioGroupPrimitive.Root
      disabled={disabled}
      aria-label={label}
      className="radio-group"
      onValueChange={onValueChange}
      value={value}
    >
      {options.map((option) => (
        <label className="radio-card" key={option.value}>
          <RadioGroupPrimitive.Item
            aria-label={
              option.recommended ? option.label + ', recommended' : option.label
            }
            aria-describedby={
              option.description ? id + option.value : undefined
            }
            className="radio-item"
            value={option.value}
          >
            <RadioGroupPrimitive.Indicator className="radio-indicator" />
          </RadioGroupPrimitive.Item>
          <span>
            <strong>
              {option.label}
              {option.recommended && (
                <span className="answer-recommendation">Recommended</span>
              )}
            </strong>
            {option.description && (
              <small id={id + option.value}>{option.description}</small>
            )}
          </span>
        </label>
      ))}
    </RadioGroupPrimitive.Root>
  );
}
