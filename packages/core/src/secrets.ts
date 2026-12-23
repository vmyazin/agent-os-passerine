// Precise shapes only. Project memory is prose, so a sentence such as
// "Auth token: stored in the keychain" must stay valid. Display redaction in
// the control plane is deliberately broader because it never blocks a save.
const SECRETS: readonly RegExp[] = [
  /-----BEGIN [^\n-]*PRIVATE KEY-----[\s\S]*?(?:-----END [^\n-]*PRIVATE KEY-----|$)/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\b(?:sk|rk|pk)_(?:live|test)_[A-Za-z0-9]{10,}/g,
  /\bxox[abeoprs]-[A-Za-z0-9-]{10,}/g,
  /\b(?:AKIA|ASIA)[0-9A-Z]{16}\b/g,
  /\bAIza[A-Za-z0-9_-]{30,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]*/g,
  // Credentials embedded in a connection string or remote URL.
  /(?<=:\/\/)[^\s/:@]*:[^\s/@]+(?=@)/g,
  /(?<=\b(?:Basic|Bearer)\s+)(?=[^\s"']*\d)[A-Za-z0-9._~+/=-]{16,}/gi,
  // A named credential followed by a value that looks generated.
  /(?<=(?:api[ _-]?key|access[ _-]?key|token|password|passwd|secret|private[ _-]?key)["']?\s*(?:[:=]|\bis\b)\s*["']?)(?=[^\s"',;]*\d)[^\s"',;]{8,}/gi,
];

export const REDACTED = '[REDACTED]';

export function redactSecrets(value: string): string {
  return SECRETS.reduce((text, shape) => text.replace(shape, REDACTED), value);
}

export function containsSecret(value: string): boolean {
  return redactSecrets(value) !== value;
}
