// src/ui/copy-log-button.tsx
'use client';

import { useState } from 'react';

import { Button } from './button';
import { CopyIcon } from './icons';

/** Copy the supplied value verbatim, including line breaks in step logs. */
export function CopyLogButton({
  text,
  label,
}: {
  readonly text: string;
  /** Names the control, since it shows only a glyph. */
  readonly label: string;
}) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle');

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState('copied');
    } catch {
      // A denied permission, an insecure origin, or a browser without the
      // API. Saying so beats a button that silently does nothing.
      setState('failed');
    }
    setTimeout(() => setState('idle'), 2_000);
  };

  return (
    <Button
      aria-label={label}
      icon={CopyIcon}
      onClick={() => void copy()}
      size="sm"
      title={label}
      variant="quiet"
    >
      <span aria-live="polite" className="step-copy-state">
        {state === 'copied' ? 'Copied' : state === 'failed' ? 'Failed' : ''}
      </span>
    </Button>
  );
}
