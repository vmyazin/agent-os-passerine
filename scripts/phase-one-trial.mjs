import { execFileSync } from 'node:child_process';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import process from 'node:process';

const mode = process.argv[2];
if (!['--fixture', '--live', '--supervision', '--alpha'].includes(mode))
  throw new Error('Use --fixture, --supervision, --alpha or --live');
const live = mode === '--live';
if (
  live &&
  (!process.env.AGENTOS_CODEX_BIN || process.env.AGENTOS_LIVE_TESTS !== '1')
)
  throw new Error('Explicit live opt-in and Codex binary required.');
const root = realpathSync(mkdtempSync(join(tmpdir(), 'passerine-trial-')));
const db = join(root, 'db');
const run = (cmd, args, options = {}) =>
  execFileSync(cmd, args, { stdio: 'inherit', ...options });
try {
  run('pnpm', ['turbo', 'run', 'build', '--filter=@agentos/adapters']);
  run(
    'initdb',
    ['-D', db, '-U', 'trial', '--auth=trust', '--locale=C', '--encoding=UTF8'],
    { stdio: 'ignore' },
  );
  // A private socket inside the owner-only scratch directory. No TCP listener.
  run('pg_ctl', [
    '-D',
    db,
    '-l',
    join(root, 'pg.log'),
    '-o',
    "-h '' -k " + root,
    '-w',
    'start',
  ]);
  try {
    const env = {
      ...process.env,
      PASSERINE_TRIAL_DIR: root,
      PASSERINE_SUPERVISION: mode === '--supervision' ? '1' : '',
      PASSERINE_TRIAL_BIN: live ? process.env.AGENTOS_CODEX_BIN : '',
    };
    for (const name of [
      'DATABASE_URL',
      'AGENTOS_LIVE_TESTS',
      'OPENAI_API_KEY',
      'CODEX_API_KEY',
      'ANTHROPIC_API_KEY',
      'GEMINI_API_KEY',
    ])
      delete env[name];
    run(
      'pnpm',
      [
        '--filter',
        '@agentos/adapters',
        'exec',
        'vitest',
        'run',
        '--config',
        'scripts/trial.config.mjs',
        mode === '--alpha'
          ? 'scripts/alpha.test.mjs'
          : 'scripts/phase-one.test.mjs',
        '--disableConsoleIntercept',
      ],
      { env },
    );
  } finally {
    run('pg_ctl', ['-D', db, '-w', 'stop']);
  }
} finally {
  rmSync(root, { recursive: true, force: true });
}
