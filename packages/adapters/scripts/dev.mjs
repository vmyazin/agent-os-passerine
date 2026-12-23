// Only the root dev command starts a private database. The deployed application
// still requires Neon and never loads this module.
import { execFileSync, spawn } from 'node:child_process';
import console from 'node:console';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import process from 'node:process';
import { URL } from 'node:url';
import { neon } from '@neondatabase/serverless';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';

const app = resolve('apps/control-plane');
// Don't blend two files that might belong to different databases.
const file = [join(app, '.env.local'), '.env.local'].find(existsSync);
if (file) process.loadEnvFile(file);
const env = process.env;
const host = env.PASSERINE_DEV_HOST === '127.0.0.1' ? '127.0.0.1' : 'localhost';
const port = env.PASSERINE_DEV_PORT || '3271';
if (!/^[0-9]{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535)
  throw new Error('Invalid PASSERINE_DEV_PORT');
let next;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'])
  process.on(signal, () => {
    if (next) next.kill(signal);
    else process.exit(1);
  });
const migrations = { migrationsFolder: resolve('drizzle') };
const expected = readMigrationFiles(migrations);
const journal = JSON.parse(
  readFileSync('drizzle/meta/_journal.json', 'utf8'),
).entries;

function checkHistory(rows, allowPending = false) {
  if (
    rows.some(
      (row, i) =>
        row.hash !== expected[i]?.hash ||
        Number(row.created_at) !== expected[i]?.folderMillis,
    )
  )
    throw new Error(
      'Database migration history differs from this checkout. Check the target database and branch.',
    );
  if (!allowPending && rows.length < expected.length)
    throw new Error(
      'Pending database migrations: ' +
        journal
          .slice(rows.length)
          .map((e) => e.tag)
          .join(', ') +
        '. Back up the database and follow README.md before migrating.',
    );
}

async function checkNeon() {
  let rows;
  try {
    const sql = neon(env.DATABASE_URL.trim(), {
      fetchOptions: { signal: globalThis.AbortSignal.timeout(15000) },
    });
    rows =
      await sql`select hash, created_at from drizzle.__drizzle_migrations order by created_at`;
  } catch {
    throw new Error(
      'Could not read the Neon migration journal. Check DATABASE_URL, connectivity and schema setup in README.md.',
    );
  }
  checkHistory(rows);
  console.log('Using configured Neon PostgreSQL.');
}

// The local cluster, workspaces, artifact files and their signing keys must
// outlive both the server and the checkout that started it.
async function localDatabase() {
  const root = resolve(
    env.PASSERINE_DEV_DIR || join(homedir(), '.passerine', 'dev'),
  );
  const db = join(root, 'postgres');
  const keysFile = join(root, 'keys.json');
  mkdirSync(root, { recursive: true, mode: 0o700 });
  if (!existsSync(keysFile)) {
    if (existsSync(join(db, 'PG_VERSION')))
      throw new Error(
        'Restore the missing keys.json before opening this local database.',
      );
    const secret = () => randomBytes(32).toString('base64url');
    const signingKeys = () =>
      JSON.stringify([{ keyId: 'local', secret: secret() }]);
    writeFileSync(
      keysFile,
      JSON.stringify({
        AGENTOS_SESSION_SECRET: secret(),
        AGENTOS_SECRET_KEY: secret(),
        AGENTOS_RUNTIME_HANDLE_KEY: secret(),
        AGENTOS_RUNTIME_OWNERSHIP_SECRET: secret(),
        AGENTOS_TEST_REPORT_KEYS_JSON: signingKeys(),
        ARTIFACT_CAPABILITY_KEYS_JSON: signingKeys(),
        GITHUB_PUBLICATION_KEYS_JSON: signingKeys(),
      }),
      { mode: 0o600, flag: 'wx' },
    );
  }
  const keys = JSON.parse(readFileSync(keysFile, 'utf8'));
  for (const name of [
    'AGENTOS_SESSION_SECRET',
    'AGENTOS_SECRET_KEY',
    'AGENTOS_RUNTIME_HANDLE_KEY',
    'AGENTOS_RUNTIME_OWNERSHIP_SECRET',
    'AGENTOS_TEST_REPORT_KEYS_JSON',
    'ARTIFACT_CAPABILITY_KEYS_JSON',
    'GITHUB_PUBLICATION_KEYS_JSON',
  ]) {
    if (typeof keys[name] !== 'string' || !keys[name])
      throw new Error(
        'Incomplete keys.json. Restore the original file before starting.',
      );
    env[name] = keys[name];
  }
  env.AGENTOS_LOCAL_STATE_DIR = join(root, 'state');
  env.AGENTOS_LOCAL_WORKSPACES_ROOT ||= join(root, 'workspaces');
  mkdirSync(env.AGENTOS_LOCAL_STATE_DIR, { recursive: true, mode: 0o700 });
  if (env.AGENTOS_LOCAL_WORKSPACES_ROOT === join(root, 'workspaces'))
    mkdirSync(env.AGENTOS_LOCAL_WORKSPACES_ROOT, {
      recursive: true,
      mode: 0o700,
    });
  env.AGENTOS_TRUSTED_TEST_COMMANDS_JSON ||=
    '{"node --test":{"executable":"node","arguments":["--test"]}}';
  env.AGENTOS_VERIFICATION_REGISTRY_HOSTS_JSON ||= '["registry.npmjs.org"]';
  if (!existsSync(join(db, 'PG_VERSION'))) {
    execFileSync(
      'initdb',
      [
        '-D',
        db,
        '-U',
        'trial',
        '--auth-local=trust',
        '--auth-host=reject',
        '--locale=C',
        '--encoding=UTF8',
      ],
      { stdio: ['ignore', 'ignore', 'inherit'] },
    );
  }
  // A short, private socket avoids Unix path limits and any TCP trust rule.
  const socket = mkdtempSync('/tmp/passerine-dev-');
  const control = (...args) =>
    execFileSync('pg_ctl', ['-D', db, '-w', ...args], { stdio: 'inherit' });
  let started = false;
  process.once('exit', () => {
    if (started) control('stop', '-m', 'fast');
    rmSync(socket, { recursive: true, force: true });
  });
  control(
    'start',
    '-l',
    join(root, 'postgres.log'),
    '-o',
    "-h '' -k " + socket,
  );
  started = true;
  const sql = postgres({
    host: socket,
    user: 'trial',
    database: 'postgres',
    max: 1,
    onnotice: () => {},
  });
  try {
    const [row] =
      await sql`select to_regclass('drizzle.__drizzle_migrations') as journal`;
    const history = () =>
      sql`select hash, created_at from drizzle.__drizzle_migrations order by created_at`;
    const rows = row.journal ? await history() : [];
    checkHistory(rows, true);
    if (rows.length < expected.length) await migrate(drizzle(sql), migrations);
    checkHistory(await history());
  } finally {
    await sql.end();
  }
  env.PASSERINE_DEV_SOCKET = socket;
  env.DATABASE_URL = 'postgresql://trial:test@db.passerine.invalid/postgres';
  env.NODE_OPTIONS = (
    (env.NODE_OPTIONS || '') +
    ' --import=' +
    new URL('./trial-postgres.mjs', import.meta.url).href
  ).trim();
  console.log('Using private local PostgreSQL in', root);
}

if (env.NODE_ENV === 'production')
  throw new Error('Development requires a non-production environment.');
if (env.AGENTOS_REPOSITORY && env.AGENTOS_REPOSITORY !== 'neon')
  throw new Error(
    'Use npm run dev:demo for memory mode. Remove AGENTOS_REPOSITORY or set it to neon for persistent development.',
  );
if (env.DATABASE_URL?.trim()) await checkNeon();
else if (env.AGENTOS_REPOSITORY === 'neon')
  throw new Error('AGENTOS_REPOSITORY=neon requires DATABASE_URL.');
else await localDatabase();

// Never enable the demo seed route or suppress reconciliation on durable data.
env.AGENTOS_REPOSITORY = 'neon';
env.AGENTOS_E2E_SEED = 'disabled';
env.AGENTOS_PUBLIC_URL = 'http://' + host + ':' + port;
console.log('Database ready. Verified', expected.length, 'migrations.');
next = spawn(
  process.execPath,
  [
    'node_modules/next/dist/bin/next',
    'dev',
    '--hostname',
    host,
    '--port',
    port,
  ],
  { cwd: app, stdio: 'inherit' },
);
const [code] = await once(next, 'exit');
process.exitCode = code ?? 1;
