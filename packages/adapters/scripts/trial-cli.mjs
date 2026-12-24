#!/usr/bin/env node
import {
  appendFileSync,
  existsSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import process from 'node:process';
import { setTimeout as delay } from 'node:timers/promises';
import { URL } from 'node:url';
import console from 'node:console';
if (process.argv[2] === 'login') {
  console.log('Logged in using ChatGPT');
  process.exit(0);
}
const task = JSON.parse(readFileSync(0, 'utf8').trim().split('\n').at(-1));
// The fixture also handles supervised feedback. A second request exercises
// the chain boundary after three delivered commits.
const usage = { input_tokens: 10, output_tokens: 10 };
function send(message) {
  writeFileSync(
    process.argv[process.argv.indexOf('--output-last-message') + 1],
    JSON.stringify(message),
  );
  console.log(JSON.stringify({ type: 'turn.completed', usage }));
}
const reply = (result) => send({ result });
async function held(name) {
  const marker = new URL('./' + name, import.meta.url);
  for (let i = 0; i < 400 && existsSync(marker); i++) await delay(50);
}
if (task.version === 'repository-brief-v1') {
  // Count real model requests, including any the control plane fails to report.
  appendFileSync(new URL('./brief-requests', import.meta.url), 'request\n');
  const refuse = new URL('./refuse-brief', import.meta.url);
  if (existsSync(refuse)) {
    unlinkSync(refuse);
    console.error('usage limit reached');
    process.exit(1);
  }
  await held('hold-brief');
  const { repositoryBrief } = await import('./trial-alpha-fixture.mjs');
  send({ brief: repositoryBrief(task.files) });
  process.exit(0);
}
if (
  task.version === 'alpha-proposal-v1' ||
  task.requiredText?.startsWith('alpha-')
) {
  const { alphaFixture } = await import('./trial-alpha-fixture.mjs');
  // Handshake with the browser so a fast fixture cannot skip the planning UI.
  await held('hold-planning');
  reply(alphaFixture(task));
  process.exit(0);
}
const rounded = task.feature?.description?.includes('rounded');
const renamed = task.feature?.description?.includes('Errands');
const required = renamed
  ? '<h1>Errands'
  : rounded
    ? 'border-radius:24px'
    : 'padding:32px';
if (task.version === 'specification-request-v1') {
  reply({
    specification: {
      version: 'feature-spec-v1',
      title: 'Revise button',
      requirements: [required],
    },
    dod: {
      version: 'definition-of-done-v2',
      criteria: [
        {
          id: rounded ? 'rounded' : 'button',
          description: required,
          verifier: 'test-report',
        },
      ],
      acceptanceTests: [
        {
          path: rounded
            ? 'test/acceptance/rounded.test.mjs'
            : 'test/acceptance/button.test.mjs',
          mode: '100644',
          content:
            "import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';assert.ok(readFileSync('index.html','utf8').includes('" +
            required +
            "'));",
        },
      ],
    },
  });
  process.exit(0);
}
const old = readFileSync('repo/index.html', 'utf8');
const next = old.includes('<h1>Tasks')
  ? old.replace('<h1>Tasks', '<h1>Errands')
  : !task.requiredText
    ? old.includes('padding:32px')
      ? old.replace('padding:32px', 'padding:32px;border-radius:24px')
      : old.replace('padding:16px', 'padding:32px')
    : task.requiredText.includes('coral')
      ? old.replace('navy', 'coral')
      : old.replace('Ready', task.requiredText);
const lie =
  next.includes('Orchid') && !existsSync(new URL('./fixed', import.meta.url));
writeFileSync(
  'repo/index.html',
  lie ? next.replace('onclick', 'removed') : next,
);
reply({
  files: ['index.html'],
  tests: {
    version: 'test-evidence-v1',
    command: 'node --test',
    passed: true,
    exitCode: 0,
  },
});
