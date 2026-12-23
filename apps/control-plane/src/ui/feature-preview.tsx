'use client';

import { useState } from 'react';
import type { FeatureRevision } from '../application/feature-history';
import { AlphaAppControl } from './alpha-app-control';
import { DeveloperPreview } from './mutation-forms';

export function FeaturePreview({
  projectId,
  revisions,
  initialId,
  baseId,
}: {
  projectId: string;
  revisions: FeatureRevision[];
  initialId: string;
  baseId: string | undefined;
}) {
  const [choice, choose] = useState(initialId);
  const revision = revisions.find((r) => r.id === choice) ?? revisions[0]!;
  const parent = revisions.find((r) => r.id === revision.parentId);
  const base = revisions.find((r) => r.id === baseId);
  return (
    <section
      id="features"
      aria-label="Feature previews"
      className="owner-panel alpha-details feature-previews"
    >
      <div className="section-heading">
        <h2>Feature preview</h2>
        <a href={'/runs/' + encodeURIComponent(revision.id)}>View run</a>
      </div>
      <label>
        Completed feature
        <select
          value={revision.id}
          onChange={(event) => {
            const id = event.currentTarget.value;
            choose(id);
            const url = new URL(location.href);
            url.searchParams.set('feature', id);
            url.hash = 'features';
            history.replaceState(history.state, '', url);
          }}
        >
          {revisions.map((r) => (
            <option key={r.id} value={r.id}>
              {r.title} · {r.sha.slice(0, 10)}
              {r.id === baseId ? ' · Latest working revision' : ''}
            </option>
          ))}
        </select>
      </label>
      <p>
        <strong>
          {baseId === revision.id ? 'Latest working revision' : 'Revision'}
        </strong>{' '}
        <code>{revision.sha.slice(0, 10)}</code> ·{' '}
        {parent
          ? 'Built on ' + parent.title + ' · ' + parent.sha.slice(0, 10) + '.'
          : revision.parentSha
            ? 'Built on ' + revision.parentSha.slice(0, 10) + '.'
            : 'Built from the configured branch.'}
        {base && base.id !== revision.id && (
          <>
            {' '}
            New features start from <strong>{base.title}</strong> ·{' '}
            {base.sha.slice(0, 10)}. You can change the starting revision in the
            feature form.
          </>
        )}
      </p>
      <AlphaAppControl
        key={revision.id}
        feature
        inline
        projectId={projectId}
        runId={revision.id}
        sha={revision.sha}
      />
      <DeveloperPreview
        key={'server-' + revision.id}
        runId={revision.id}
        inline
      />
    </section>
  );
}
