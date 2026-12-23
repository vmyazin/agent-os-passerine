import { expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { planAlpha } from './alpha-planner.js';

it('accepts only authenticated structured planning answers without tools or writes', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'alpha-'));
  const bin = join(dir, 'fake.cjs');
  async function run(result: string, login = 'Logged in using ChatGPT') {
    await writeFile(
      bin,
      `#!/usr/bin/env node
if(process.argv[2]==='login'){console.log(${JSON.stringify(login)});process.exit(0)}
const fs=require('node:fs');
const schema=fs.readFileSync(process.argv[process.argv.indexOf('--output-schema')+1],'utf8');
if(schema.includes('"oneOf"') || !schema.includes('"anyOf"'))process.exit(1);
if(fs.readdirSync('repo').length||!fs.readFileSync(0,'utf8').includes('alpha-proposal-v1'))process.exit(1)
fs.writeFileSync(process.argv[process.argv.indexOf('--output-last-message')+1],${JSON.stringify(result)});`,
      { mode: 0o700 },
    );
    return planAlpha(
      bin,
      {
        brief: 'Track invoices',
        answers: [],
        memory: '',
        html: '',
        available: 3,
        command: 'node --test',
        prior: null,
        reason: null,
      },
      AbortSignal.timeout(5000),
    );
  }
  try {
    const reply = {
      result: {
        kind: 'question',
        question: {
          question: 'Tax?',
          impact: 'Totals',
          options: [
            { title: 'Exclude tax', answer: 'Do not add tax.' },
            { title: 'Include tax', answer: 'Add tax at checkout.' },
          ],
        },
      },
    };
    expect((await run(JSON.stringify(reply))).result).toEqual(reply.result);
    await expect(run('not JSON')).rejects.toThrow();
    await expect(
      run(JSON.stringify({ ...reply, command: 'sh' })),
    ).rejects.toThrow();
    await expect(run('{}', 'Logged in using an API key')).rejects.toThrow();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
