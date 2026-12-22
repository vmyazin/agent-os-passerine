import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { runLocalBaseline } from './local-baseline';

describe.skipIf(
  !existsSync('/usr/bin/sandbox-exec') && !existsSync('/usr/bin/bwrap'),
)('isolated baseline', () => {
  it('executes only a disposable snapshot with no ambient secrets or access to private host files', async () => {
    const root = await mkdtemp(join(tmpdir(), 'baseline-private-'));
    const privateFile = join(root, 'private.txt');
    try {
      await writeFile(privateFile, 'unchanged');
      const result = await runLocalBaseline(
        [
          {
            path: 'test/smoke.test.mjs',
            mode: '100644',
            content: `
        import { readFileSync,writeFileSync } from 'node:fs';
        import assert from 'node:assert/strict';
        assert.throws(()=>readFileSync(${JSON.stringify(privateFile)}));
        assert.throws(()=>writeFileSync(${JSON.stringify(privateFile)},'changed'));
        assert.equal(process.env.USER, undefined);
        writeFileSync('result.txt','ok');
      `,
          },
        ],
        'node --test',
      );
      expect(result).toBe('passed');
      expect(await readFile(privateFile, 'utf8')).toBe('unchanged');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
  it
    .skipIf(
      !existsSync(join(homedir(), '.cache/node/corepack/v1/pnpm/11.12.0')),
    )
    .each(['npm test', 'pnpm test'] as const)(
    'can run %s offline for the scaffold',
    async (command) => {
      expect(
        await runLocalBaseline(
          [
            {
              path: 'package.json',
              mode: '100644',
              content: JSON.stringify({
                name: 'baseline',
                private: true,
                packageManager: 'pnpm@11.12.0',
                scripts: { test: 'node --test' },
              }),
            },
            { path: 'smoke.test.mjs', mode: '100644', content: 'export {}' },
          ],
          command,
        ),
      ).toBe('passed');
    },
  );
  it('returns a failed result on test errors', async () => {
    expect(
      await runLocalBaseline(
        [{ path: 'bad.test.js', mode: '100644', content: 'process.exit(2);' }],
        'node --test',
      ),
    ).toBe('failed');
  });
});
