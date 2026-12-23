#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import process from 'node:process';
import console from 'node:console';
import assert from 'node:assert/strict';
if (process.argv.at(-2) === 'auth' && process.argv.at(-1) === 'status') {
  console.log(
    JSON.stringify({
      loggedIn: true,
      authMethod: 'claude.ai',
      apiProvider: 'firstParty',
      subscriptionType: 'pro',
    }),
  );
  process.exit(0);
}
const lines = readFileSync(0, 'utf8').trim().split('\n');
const request = JSON.parse(lines.at(-1));
if (request.version === 'alpha-proposal-v1') {
  const { alphaFixture } = await import('./trial-alpha-fixture.mjs');
  assert.ok(!('command' in request || 'html' in request));
  respond(alphaFixture(request));
  process.exit(0);
}
const task = JSON.parse(lines.at(-2));
const files = request;
const html = JSON.parse(files['source-bundle.json']).files.find(
  (file) => file.path === 'index.html',
)?.content;
if (task.requiredText?.startsWith('alpha-')) {
  const { renderTrialPage } = await import('./trial-alpha-fixture.mjs');
  assert.equal(task.allowedPath, 'index.html');
  assert.equal(task.requiredTestCommand, 'node --test');
  respond({
    command: task.requiredTestCommand,
    proposal: {
      version: 'change-set-v1',
      changes: [
        {
          operation: html === undefined ? 'add' : 'modify',
          path: 'index.html',
          mode: '100644',
          content: renderTrialPage(task.requiredText, html),
        },
      ],
    },
  });
  process.exit(0);
}
assert.ok(html.includes('Cedar counter') && html.includes('background:coral'));
const padding = /Button padding must be (\d+)px\./.exec(
  task.projectMemory,
)?.[1];
assert.ok(padding, 'Missing decision in ' + task.version);
const required = 'padding:' + padding + 'px';
let result;
if (task.version === 'specification-request-v1') {
  assert.match(task.feature.description, /Enlarge the button/);
  result = {
    specification: {
      version: 'feature-spec-v1',
      title: 'Enlarge the counter button',
      requirements: [required],
    },
    dod: {
      version: 'definition-of-done-v2',
      criteria: [
        { id: 'padding', description: required, verifier: 'test-report' },
      ],
      acceptanceTests: [
        {
          path: 'test/acceptance/padding.test.mjs',
          mode: '100644',
          content:
            "import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';assert.ok(readFileSync('index.html','utf8').includes('" +
            required +
            "'));",
        },
      ],
    },
  };
} else {
  assert.equal(task.version, 'implementation-request-v1');
  result = {
    command: 'node --test',
    proposal: {
      version: 'change-set-v1',
      changes: [
        {
          operation: 'modify',
          path: 'index.html',
          mode: '100644',
          content: html.replace('padding:16px', required),
        },
      ],
    },
  };
}
respond(result);
function respond(result) {
  console.log(
    JSON.stringify({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: JSON.stringify({ result }),
      usage: { input_tokens: 20, output_tokens: 10 },
    }),
  );
}
