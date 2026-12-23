import { expect, it, vi } from 'vitest';
import { briefExcerpts } from './repository-brief.js';

it('balances documentation and code within fixed read and prompt limits', async () => {
  const sha = 'f'.repeat(40);
  const blobs = Array.from({ length: 10 }, (_, i) =>
    ['docs/' + i + '.md', 'src/' + i + '.js'].map((path) => ({
      path,
      sha,
      size: 4000,
    })),
  ).flat();
  const read = vi.fn(async () => 'x'.repeat(4000));
  const files = await briefExcerpts(
    [{ path: 'README.md', sha, size: 200000 }, ...blobs],
    read,
  );
  expect(read).toHaveBeenCalledTimes(8);
  expect(files.filter((f) => f.path.startsWith('docs/'))).toHaveLength(4);
  expect(files.filter((f) => f.path.startsWith('src/'))).toHaveLength(4);
  expect(files.every((f) => f.text.length === 3000)).toBe(true);
});
