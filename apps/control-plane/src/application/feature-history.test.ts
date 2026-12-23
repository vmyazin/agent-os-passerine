import { it, expect } from 'vitest';
import { isoTimestamp } from '@agentos/core';
import { workingRevision, type FeatureRevision } from './feature-history';

function revision(
  id: string,
  parent?: FeatureRevision,
  alpha = false,
): FeatureRevision {
  return {
    id,
    title: id,
    sha: id.repeat(40),
    alpha,
    currentConfig: true,
    parentId: parent?.id,
    parentSha: parent?.sha,
    updatedAt: isoTimestamp('2026-12-23T00:00:00.000Z'),
  };
}
it('keeps a verified counter ahead of a standalone heading and advances through its completed descendants', () => {
  const failed = revision('a', undefined, true);
  const counter = revision('b', failed, true);
  const heading = revision('c');
  const both = revision('d', counter);
  const next = revision('e', both);
  const history = [heading, counter, failed];
  expect(workingRevision(history, counter)).toEqual(counter);
  expect(workingRevision([next, both, ...history], counter)).toEqual(next);
  expect(
    workingRevision([{ ...both, parentSha: failed.sha }, ...history], counter),
  ).toEqual(counter);
  expect(
    workingRevision([{ ...both, currentConfig: false }, ...history], counter),
  ).toEqual(counter);
});
it('ignores unverified plan tasks and previous configurations, using the newest ordinary delivery without an anchor', () => {
  const standalone = revision('a');
  const old = { ...revision('c'), currentConfig: false };
  const pending = revision('d', undefined, true);
  expect(workingRevision([pending, old, standalone])).toEqual(standalone);
  expect(workingRevision([pending, old])).toBeUndefined();
});
