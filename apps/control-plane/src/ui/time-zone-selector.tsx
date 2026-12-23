'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';

import { formatDisplayDateTime } from './format-timestamp';
import { useClientReady } from './use-client-ready';
import { Button } from './button';

export function TimeZoneSelector({
  currentTimeZone,
  previewTime,
  timeZones,
}: {
  readonly currentTimeZone: string;
  readonly previewTime: string;
  readonly timeZones: readonly string[];
}) {
  const router = useRouter();
  const clientReady = useClientReady();
  const [timeZone, setTimeZone] = useState(currentTimeZone);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const valid = timeZones.includes(timeZone);

  const save = async () => {
    if (pending || !valid || timeZone === currentTimeZone) return;
    setPending(true);
    setMessage('Saving…');
    try {
      const response = await fetch('/api/preferences/time-zone', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeZone }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => ({}))) as {
          error?: { message?: string };
        };
        setMessage(body.error?.message ?? 'Could not save the time zone.');
        return;
      }
      setMessage('Saved. Updating displayed times…');
      router.refresh();
    } finally {
      setPending(false);
    }
  };

  return (
    <section aria-labelledby="operator-time-title" className="settings-panel">
      <h2 id="operator-time-title">Personal preferences</h2>
      <div className="settings-control">
        <label htmlFor="operator-time-zone">Timezone</label>
        <input
          aria-describedby="time-zone-preview time-zone-message"
          autoComplete="off"
          disabled={!clientReady || pending}
          id="operator-time-zone"
          list="operator-time-zones"
          onChange={(event) => {
            setTimeZone(event.target.value);
            setMessage('');
          }}
          spellCheck={false}
          value={timeZone}
        />
        <datalist id="operator-time-zones">
          {timeZones.map((zone) => (
            <option key={zone} value={zone} />
          ))}
        </datalist>
        <p className="settings-preview" id="time-zone-preview">
          Preview ·{' '}
          {valid
            ? formatDisplayDateTime(previewTime, timeZone)
            : 'Choose a timezone from the list.'}
        </p>
        <div className="button-row">
          <Button
            disabled={pending || !valid || timeZone === currentTimeZone}
            onClick={() => void save()}
          >
            {pending ? 'Saving…' : 'Save timezone'}
          </Button>
        </div>
        <p aria-live="polite" id="time-zone-message">
          {message}
        </p>
      </div>
    </section>
  );
}
