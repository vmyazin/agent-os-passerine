import { isoTimestamp } from '@agentos/core';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { ProjectsTable } from './projects-table';

const project = (id: string, updatedAt: string) => ({
  id,
  name: id,
  binding: id,
  runCount: 0,
  updatedAt: isoTimestamp(updatedAt),
});

describe('ProjectsTable', () => {
  it('lists the most recently updated project first', () => {
    const markup = renderToStaticMarkup(
      <ProjectsTable
        projects={[
          project('oldest', '2026-08-01T10:00:00.000000Z'),
          project('newest', '2026-08-03T10:00:00.000000Z'),
          project('middle', '2026-08-02T10:00:00.000000Z'),
        ]}
        timeZone="UTC"
      />,
    );
    const order = [...markup.matchAll(/href="\/projects\/([^"]+)"/g)].map(
      (match) => match[1],
    );
    expect(order).toEqual(['newest', 'middle', 'oldest']);
  });
});
