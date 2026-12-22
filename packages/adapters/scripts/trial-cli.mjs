#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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
function reply(result) {
  writeFileSync(
    process.argv[process.argv.indexOf('--output-last-message') + 1],
    JSON.stringify({ result }),
  );
  console.log(JSON.stringify({ type: 'turn.completed', usage }));
}
if (
  task.version === 'alpha-proposal-v1' ||
  task.requiredText?.startsWith('alpha-')
) {
  const { alphaFixture } = await import('./trial-alpha-fixture.mjs');
  // Handshake with the browser so a fast fixture cannot skip the planning UI.
  const marker = new URL('./hold-planning', import.meta.url);
  for (let i = 0; i < 400 && existsSync(marker); i++) await delay(50);
  reply(alphaFixture(task));
  process.exit(0);
}
const rounded = task.feature?.description?.includes('rounded');
const required = rounded ? 'border-radius:24px' : 'padding:32px';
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
const next = !task.requiredText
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
