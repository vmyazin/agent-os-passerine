/**
 * An advisory check of a submitted result against the step's output contract,
 * run while the session is still open.
 *
 * The workflow validates the same payload with Zod once the session has
 * closed, and that check is the authority. By then the only remedy left is to
 * fail the step permanently: the model has finished, the session is gone, and
 * a run that spent twenty minutes producing correct artifacts is discarded
 * over the shape of the envelope naming them. This runs early enough to hand
 * the reasons back as a tool error, which is the one form the model can act
 * on.
 *
 * It understands the JSON Schema keywords `z.toJSONSchema` emits for these
 * contracts and ignores every other one, so it is deliberately incomplete in
 * the safe direction: it may pass something Zod later rejects, but it must
 * never reject something Zod would have accepted. Anything it does not
 * recognise is left alone rather than guessed at.
 */

const MAX_ISSUES = 12;

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function describe(value: unknown): string {
  if (value === undefined) return 'missing';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return `a ${typeof value}`;
}

function matchesType(value: unknown, type: string): boolean {
  switch (type) {
    case 'object':
      return record(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'integer':
      return typeof value === 'number' && Number.isInteger(value);
    case 'number':
      return typeof value === 'number' && Number.isFinite(value);
    case 'boolean':
      return typeof value === 'boolean';
    case 'null':
      return value === null;
    default:
      // An unknown type keyword is not evidence of a problem.
      return true;
  }
}

function label(path: readonly string[]): string {
  return path.length === 0 ? 'the result' : path.join('.');
}

function walk(
  value: unknown,
  schema: unknown,
  path: readonly string[],
  issues: string[],
): void {
  if (issues.length >= MAX_ISSUES || !record(schema)) return;

  const type = schema.type;
  if (typeof type === 'string' && !matchesType(value, type)) {
    issues.push(`${label(path)}: expected ${type}, got ${describe(value)}`);
    return;
  }

  if ('const' in schema && value !== schema.const) {
    issues.push(
      `${label(path)}: must be ${JSON.stringify(schema.const)}, got ${
        value === undefined ? 'missing' : JSON.stringify(value)
      }`,
    );
    return;
  }

  if (Array.isArray(schema.enum) && !schema.enum.includes(value)) {
    issues.push(
      `${label(path)}: must be one of ${schema.enum
        .map((entry) => JSON.stringify(entry))
        .join(', ')}`,
    );
    return;
  }

  if (typeof value === 'string') {
    const pattern = schema.pattern;
    if (typeof pattern === 'string') {
      let expression: RegExp | undefined;
      try {
        expression = new RegExp(pattern, 'u');
      } catch {
        // A pattern this runtime cannot compile is not the payload's fault.
      }
      if (expression !== undefined && !expression.test(value))
        issues.push(`${label(path)}: does not match ${pattern}`);
    }
    if (typeof schema.minLength === 'number' && value.length < schema.minLength)
      issues.push(
        `${label(path)}: shorter than ${String(schema.minLength)} characters`,
      );
    if (typeof schema.maxLength === 'number' && value.length > schema.maxLength)
      issues.push(
        `${label(path)}: longer than ${String(schema.maxLength)} characters`,
      );
  }

  if (typeof value === 'number') {
    if (typeof schema.minimum === 'number' && value < schema.minimum)
      issues.push(`${label(path)}: below ${String(schema.minimum)}`);
    if (typeof schema.maximum === 'number' && value > schema.maximum)
      issues.push(`${label(path)}: above ${String(schema.maximum)}`);
    if (
      typeof schema.exclusiveMinimum === 'number' &&
      value <= schema.exclusiveMinimum
    )
      issues.push(
        `${label(path)}: must be greater than ${String(
          schema.exclusiveMinimum,
        )}`,
      );
    if (
      typeof schema.exclusiveMaximum === 'number' &&
      value >= schema.exclusiveMaximum
    )
      issues.push(
        `${label(path)}: must be less than ${String(schema.exclusiveMaximum)}`,
      );
  }

  if (record(value)) {
    const properties = record(schema.properties) ? schema.properties : {};
    if (Array.isArray(schema.required))
      for (const key of schema.required) {
        if (issues.length >= MAX_ISSUES) return;
        if (typeof key === 'string' && !(key in value))
          issues.push(`${label([...path, key])}: missing`);
      }
    if (schema.additionalProperties === false)
      for (const key of Object.keys(value)) {
        if (issues.length >= MAX_ISSUES) return;
        if (!(key in properties))
          issues.push(`${label([...path, key])}: not part of the contract`);
      }
    for (const [key, child] of Object.entries(properties)) {
      if (issues.length >= MAX_ISSUES) return;
      if (key in value) walk(value[key], child, [...path, key], issues);
    }
    return;
  }

  if (Array.isArray(value) && schema.items !== undefined)
    for (const [index, entry] of value.entries()) {
      if (issues.length >= MAX_ISSUES) return;
      walk(entry, schema.items, [...path, String(index)], issues);
    }
}

/**
 * Returns one line per problem found, empty when the value looks acceptable
 * or when there is no schema to check it against.
 */
export function checkOutputContract(
  value: unknown,
  schema: unknown,
): readonly string[] {
  if (!record(schema)) return [];
  const issues: string[] = [];
  walk(value, schema, [], issues);
  return issues;
}
