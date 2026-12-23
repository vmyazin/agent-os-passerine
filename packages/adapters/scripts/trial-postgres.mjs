// Preloaded only for local PostgreSQL development and trials. Translate the Neon driver's
// text/array wire format to the private PostgreSQL socket. There is no HTTP
// listener for SQL and no runtime switch in the application.
import postgres from 'postgres';
import console from 'node:console';
import process from 'node:process';
const { Request, Response } = globalThis;
const root =
  process.env.PASSERINE_DEV_SOCKET ?? process.env.PASSERINE_TRIAL_DIR;
if (
  !root ||
  process.env.NODE_ENV === 'production' ||
  process.env.DATABASE_URL !==
    'postgresql://trial:test@db.passerine.invalid/postgres'
)
  throw new Error('Expected the private local PostgreSQL socket');
const sql = postgres({
  host: root,
  user: 'trial',
  database: 'postgres',
  max: 10,
  idle_timeout: 2,
  // Neon already encoded the parameters as wire text, including JSON,
  // booleans and timestamps. Serializing twice changes their meaning.
  fetch_types: false,
  types: {
    wire: {
      to: 3802,
      from: [114, 3802, 16, 17, 1082, 1114, 1184],
      serialize: String,
      parse: String,
    },
  },
});
const original = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : (input.url ?? String(input));
  if (url !== 'https://api.passerine.invalid/sql') return original(input, init);
  const { query, params } = await new Request(input, init).json();
  if (!query) throw new Error('Unexpected SQL batch');
  try {
    const result = await sql.unsafe(query, params).raw();
    return Response.json({
      fields: result.columns.map((c) => ({ name: c.name, dataTypeID: c.type })),
      rows: result.map((row) =>
        row.map((v) => (v === null ? null : v.toString('utf8'))),
      ),
      command: result.command,
      rowCount: result.count,
    });
  } catch (error) {
    console.error('Local PostgreSQL', error.code);
    return Response.json(
      {
        message: error.message,
        code: error.code,
        detail: error.detail,
        constraint: error.constraint_name,
      },
      { status: 400 },
    );
  }
};
