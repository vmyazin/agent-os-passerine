import { expect, it } from 'vitest';
import { REDACTED, containsSecret, redactSecrets } from './secrets.js';

// Assembled at runtime so repository scanners do not flag this file.
const join = (...parts: string[]) => parts.join('');
it.each([
  join('ghp', '_', 'a1'.repeat(18)),
  join('sk', '-ant-', 'x9'.repeat(12)),
  join('AKIA', 'ABCDEFGH12345678'),
  join('xox', 'b-1234567890-abcdef'),
  join('postgres://owner:', 'hunter2', '@db.example/app'),
  join('Authorization: Bearer ', 'abc123'.repeat(4)),
  join('DATABASE_PASSWORD=', 'correct7horse'),
  join('The API key is ', 'q8w7e6r5t4'),
  join('-----BEGIN PRIVATE KEY-----\nMIIB', '\n-----END PRIVATE KEY-----'),
])('finds and removes a credential from %#', (value) => {
  expect(containsSecret(value)).toBe(true);
  const redacted = redactSecrets(value);
  expect(redacted).toContain(REDACTED);
  expect(containsSecret(redacted)).toBe(false);
});

it.each([
  'Auth token: stored in the system keychain.',
  'Passwords are hashed with argon2id. Never log a secret.',
  'Authorization: only owners can approve.',
  'Use https://example.com:8080/docs for the API reference.',
])('keeps ordinary guidance about credentials: %s', (value) => {
  expect(containsSecret(value)).toBe(false);
  expect(redactSecrets(value)).toBe(value);
});
