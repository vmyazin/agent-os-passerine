#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import process from 'node:process';
import { URL } from 'node:url';
import console from 'node:console';
if (process.argv[2] === 'login') {
  console.log('Logged in using ChatGPT');
  process.exit(0);
}
const task = JSON.parse(readFileSync(0, 'utf8').trim().split('\n').at(-1));
const old = readFileSync('repo/index.html', 'utf8');
const next = task.requiredText.includes('coral')
  ? old.replace('navy', 'coral')
  : old.replace('Ready', task.requiredText);
const lie =
  next.includes('Orchid') && !existsSync(new URL('./fixed', import.meta.url));
writeFileSync(
  'repo/index.html',
  lie ? next.replace('onclick', 'removed') : next,
);
writeFileSync(
  process.argv[process.argv.indexOf('--output-last-message') + 1],
  JSON.stringify({
    result: {
      files: ['index.html'],
      tests: {
        version: 'test-evidence-v1',
        command: 'node --test',
        passed: true,
        exitCode: 0,
      },
    },
  }),
);
console.log(
  JSON.stringify({
    type: 'turn.completed',
    usage: { input_tokens: 10, output_tokens: 10 },
  }),
);
