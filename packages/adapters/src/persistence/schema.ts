import { isoTimestamp, type IsoTimestamp, type JsonValue } from '@agentos/core';
import { sql } from 'drizzle-orm';
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  boolean,
  check,
  customType,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
} from 'drizzle-orm/pg-core';

function normalizeTimestampDriverValue(value: Date | string): IsoTimestamp {
  if (value instanceof Date) return isoTimestamp(value.toISOString());

  const withSeparator = value.replace(' ', 'T');
  const withOffsetMinutes = withSeparator
    .replace(/([+-]\d{2})$/, '$1:00')
    .replace(/([+-]\d{2})(\d{2})$/, '$1:$2');
  const withFraction = withOffsetMinutes.replace(
    /(T\d{2}:\d{2}:\d{2})(?=Z|[+-])/,
    '$1.000000',
  );
  // Date normalizes the offset but discards sub-millisecond digits.
  const fraction = withFraction.split('.')[1]!.split(/[Z+-]/)[0]!;
  return isoTimestamp(
    new Date(withFraction).toISOString().slice(0, -1) +
      fraction.padEnd(6, '0').slice(3) +
      'Z',
  );
}

const instantType = customType<{
  data: IsoTimestamp;
  driverData: Date | string;
}>({
  dataType: () => 'timestamp with time zone',
  fromDriver: normalizeTimestampDriverValue,
  toDriver: (value) => value,
});
const instant = (name: string) => instantType(name);
const json = (name: string) => jsonb(name).$type<JsonValue>();
const bytewise = (column: AnyPgColumn) => sql`${column} collate "C"`;

export const runStatus = pgEnum('run_status', [
  'pending',
  'running',
  'waiting',
  'succeeded',
  'failed',
  'cancelled',
]);
export const externalSessionStatus = pgEnum('external_session_status', [
  'active',
  'completed',
  'cancelled',
  'failed',
]);
export const approvalStatus = pgEnum('approval_status', [
  'pending',
  'consumed',
  'expired',
]);
export const inboxStatus = pgEnum('inbox_status', ['pending', 'replied']);
export const backlogStatus = pgEnum('backlog_status', [
  'active',
  'paused',
  'completed',
]);
export const backlogItemStatus = pgEnum('backlog_item_status', [
  'pending',
  'running',
  'succeeded',
  'skipped',
  'failed',
]);
export const goalStatus = pgEnum('goal_status', [
  'pending',
  'satisfied',
  'failed',
]);
export const workflowEffectStatus = pgEnum('workflow_effect_status', [
  'pending',
  'started',
  'succeeded',
  'failed',
  'dead_letter',
]);

export const workflowReconciliationCursors = pgTable(
  'workflow_reconciliation_cursors',
  {
    cursorKey: text('cursor_key').primaryKey(),
    cursorAt: instant('cursor_at').notNull(),
    cursorId: text('cursor_id').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
);

export const userPreferences = pgTable(
  'user_preferences',
  {
    login: text('login').primaryKey(),
    timeZone: text('time_zone').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    check(
      'user_preferences_required_text',
      sql`length(${table.login}) between 1 and 255 and length(${table.timeZone}) between 1 and 255`,
    ),
  ],
);

/** The only id `app_settings` accepts; see the table's singleton check. */
export const APP_SETTINGS_ID = 'global';

/**
 * Installation-wide settings, as exactly one row.
 *
 * The primary key is pinned to a single value so a second row cannot exist:
 * a setting that decides how every run executes must have one answer, and a
 * duplicate row would make which answer wins depend on read order.
 */
export const appSettings = pgTable(
  'app_settings',
  {
    id: text('id').primaryKey(),
    runModelId: text('run_model_id'),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    check('app_settings_singleton', sql`${table.id} = 'global'`),
    check(
      'app_settings_bounded_text',
      sql`${table.runModelId} is null or length(${table.runModelId}) between 1 and 255`,
    ),
  ],
);

/**
 * Model provider API keys, encrypted with a key this database does not hold.
 *
 * The column is named for what it contains. Nothing here is readable without
 * the environment's secret key, and the hint is deliberately short enough to
 * identify a credential without reconstructing it.
 */
export const providerCredentials = pgTable(
  'provider_credentials',
  {
    providerId: text('provider_id').primaryKey(),
    sealedApiKey: text('sealed_api_key').notNull(),
    hint: text('hint').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    check(
      'provider_credentials_bounded_text',
      sql`length(${table.providerId}) between 1 and 64 and length(${table.sealedApiKey}) between 1 and 32768 and length(${table.hint}) between 0 and 8`,
    ),
  ],
);

export const projects = pgTable(
  'projects',
  {
    id: text('id').primaryKey(),
    name: text('name').notNull(),
    repository: text('repository'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    index('projects_created_idx').on(table.createdAt, bytewise(table.id)),
  ],
);

export const projectDocuments = pgTable(
  'project_documents',
  {
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    key: text('key').notNull(),
    revision: integer('revision').notNull(),
    data: json('data').notNull(),
  },
  (table) => [primaryKey({ columns: [table.projectId, table.key] })],
);

export const projectSources = pgTable(
  'project_sources',
  {
    projectId: text('project_id')
      .primaryKey()
      .references(() => projects.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    sourceKey: text('source_key').notNull(),
    defaultBranch: text('default_branch').notNull(),
    repositoryUrl: text('repository_url'),
    githubOwner: text('github_owner'),
    githubName: text('github_name'),
    repositoryId: bigint('repository_id', { mode: 'number' }),
    readerInstallationId: bigint('reader_installation_id', { mode: 'number' }),
    publisherInstallationId: bigint('publisher_installation_id', {
      mode: 'number',
    }),
    localPath: text('local_path'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    unique('project_sources_source_key_unique').on(table.sourceKey),
    unique('project_sources_repository_id_unique').on(table.repositoryId),
    check(
      'project_sources_kind_valid',
      sql`${table.kind} in ('github','local')`,
    ),
    check(
      'project_sources_provider_shape',
      sql`(${table.kind} = 'github' and ${table.repositoryUrl} is not null and ${table.githubOwner} is not null and ${table.githubName} is not null and ${table.repositoryId} is not null and ${table.readerInstallationId} is not null and ${table.localPath} is null) or (${table.kind} = 'local' and ${table.repositoryUrl} is null and ${table.githubOwner} is null and ${table.githubName} is null and ${table.repositoryId} is null and ${table.readerInstallationId} is null and ${table.publisherInstallationId} is null and ${table.localPath} is not null)`,
    ),
    check(
      'project_sources_repository_id_safe',
      sql`${table.repositoryId} is null or (${table.repositoryId} > 0 and ${table.repositoryId} <= 9007199254740991)`,
    ),
    check(
      'project_sources_reader_installation_id_safe',
      sql`${table.readerInstallationId} is null or (${table.readerInstallationId} > 0 and ${table.readerInstallationId} <= 9007199254740991)`,
    ),
    check(
      'project_sources_publisher_installation_id_safe',
      sql`${table.publisherInstallationId} is null or (${table.publisherInstallationId} > 0 and ${table.publisherInstallationId} <= 9007199254740991)`,
    ),
    check(
      'project_sources_required_text',
      sql`length(${table.sourceKey}) between 1 and 4096 and length(${table.defaultBranch}) between 1 and 255`,
    ),
  ],
);

export const projectSourceImportRequests = pgTable(
  'project_source_import_requests',
  {
    idempotencyKey: text('idempotency_key').primaryKey(),
    fingerprint: text('fingerprint').notNull(),
    sourceKey: text('source_key').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    createdAt: instant('created_at').notNull(),
  },
  (table) => [
    check(
      'project_source_import_requests_required_text',
      sql`length(${table.idempotencyKey}) between 1 and 200 and length(${table.fingerprint}) between 1 and 512 and length(${table.sourceKey}) between 1 and 4096`,
    ),
  ],
);

export const configRevisions = pgTable(
  'config_revisions',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    revision: integer('revision').notNull(),
    config: json('config').notNull(),
    configDigest: text('config_digest').notNull(),
    modelDigest: text('model_digest').notNull(),
    promptDigest: text('prompt_digest').notNull(),
    environmentDigest: text('environment_digest').notNull(),
    policyDigest: text('policy_digest').notNull(),
    repositorySha: text('repository_sha').notNull(),
    createdAt: instant('created_at').notNull(),
  },
  (table) => [
    unique('config_revisions_project_revision_unique').on(
      table.projectId,
      table.revision,
    ),
    check('config_revisions_revision_positive', sql`${table.revision} > 0`),
    index('config_revisions_project_created_idx').on(
      table.projectId,
      table.createdAt,
      bytewise(table.id),
    ),
  ],
);

export const workflowRuns = pgTable(
  'workflow_runs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    configRevisionId: text('config_revision_id').references(
      () => configRevisions.id,
      { onDelete: 'restrict' },
    ),
    pipeline: text('pipeline').notNull(),
    idempotencyFingerprint: text('idempotency_fingerprint'),
    status: runStatus('status').notNull(),
    input: json('input'),
    output: json('output'),
    error: json('error'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
    startedAt: instant('started_at'),
    completedAt: instant('completed_at'),
    cleanupAt: instant('cleanup_at'),
    stateVersion: integer('state_version').notNull().default(0),
  },
  (table) => [
    index('workflow_runs_status_idx').on(
      table.projectId,
      table.status,
      table.createdAt,
      bytewise(table.id),
    ),
    index('workflow_runs_cleanup_idx')
      .on(table.cleanupAt)
      .where(sql`${table.cleanupAt} is not null`),
    index('workflow_runs_created_idx').on(table.createdAt, bytewise(table.id)),
    index('workflow_runs_project_created_idx').on(
      table.projectId,
      table.createdAt,
      bytewise(table.id),
    ),
    index('workflow_runs_status_created_idx').on(
      table.status,
      table.createdAt,
      bytewise(table.id),
    ),
  ],
);

export const workflowEffects = pgTable(
  'workflow_effects',
  {
    key: text('effect_key').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    inputFingerprint: text('input_fingerprint').notNull(),
    status: workflowEffectStatus('status').notNull(),
    externalRef: text('external_ref'),
    output: json('output'),
    error: text('error'),
    ownerId: text('owner_id'),
    leaseVersion: integer('lease_version').notNull().default(0),
    leaseExpiresAt: instant('lease_expires_at'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    index('workflow_effects_run_status_idx').on(
      table.runId,
      table.status,
      table.createdAt,
      bytewise(table.key),
    ),
  ],
);

export const workflowSessionLeases = pgTable('workflow_session_leases', {
  leaseKey: text('lease_key').primaryKey(),
  runId: text('run_id')
    .notNull()
    .references(() => workflowRuns.id, { onDelete: 'cascade' }),
  stepKey: text('step_key').notNull(),
  expiresAt: instant('expires_at').notNull(),
  updatedAt: instant('updated_at').notNull(),
});

export const workflowBudgetReservations = pgTable(
  'workflow_budget_reservations',
  {
    reservationKey: text('reservation_key').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    stepKey: text('step_key').notNull(),
    estimatedMicrodollars: bigint('estimated_microdollars', {
      mode: 'number',
    }).notNull(),
    expiresAt: instant('expires_at').notNull(),
    createdAt: instant('created_at').notNull(),
  },
  (table) => [
    index('workflow_budget_reservations_run_idx').on(
      table.runId,
      table.expiresAt,
      bytewise(table.reservationKey),
    ),
  ],
);

export const configSnapshots = pgTable(
  'config_snapshots',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    configRevisionId: text('config_revision_id')
      .notNull()
      .references(() => configRevisions.id, { onDelete: 'restrict' }),
    config: json('config').notNull(),
    configDigest: text('config_digest').notNull(),
    modelDigest: text('model_digest').notNull(),
    promptDigest: text('prompt_digest').notNull(),
    environmentDigest: text('environment_digest').notNull(),
    policyDigest: text('policy_digest').notNull(),
    repositorySha: text('repository_sha').notNull(),
    createdAt: instant('created_at').notNull(),
  },
  (table) => [
    index('config_snapshots_run_created_idx').on(
      table.runId,
      table.createdAt,
      bytewise(table.id),
    ),
  ],
);

export const stepRuns = pgTable(
  'step_runs',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    stepKey: text('step_key').notNull(),
    attempt: integer('attempt').notNull(),
    status: runStatus('status').notNull(),
    input: json('input'),
    output: json('output'),
    error: json('error'),
    externalSessionId: text('external_session_id').references(
      (): AnyPgColumn => externalSessions.id,
      { onDelete: 'set null' },
    ),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
    startedAt: instant('started_at'),
    completedAt: instant('completed_at'),
    cleanupAt: instant('cleanup_at'),
  },
  (table) => [
    unique('step_runs_run_step_attempt_unique').on(
      table.runId,
      table.stepKey,
      table.attempt,
    ),
    check('step_runs_attempt_positive', sql`${table.attempt} > 0`),
    index('step_runs_cleanup_idx')
      .on(table.cleanupAt)
      .where(sql`${table.cleanupAt} is not null`),
    index('step_runs_run_order_idx').on(
      table.runId,
      bytewise(table.stepKey),
      table.attempt,
    ),
  ],
);

export const externalSessions = pgTable(
  'external_sessions',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    stepRunId: text('step_run_id').references(() => stepRuns.id, {
      onDelete: 'set null',
    }),
    provider: text('provider').notNull(),
    externalId: text('external_id').notNull(),
    status: externalSessionStatus('status').notNull(),
    state: json('state'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at'),
    cleanupAt: instant('cleanup_at'),
  },
  (table) => [
    unique('external_sessions_provider_external_unique').on(
      table.provider,
      table.externalId,
    ),
    index('external_sessions_cleanup_idx')
      .on(table.cleanupAt)
      .where(sql`${table.cleanupAt} is not null`),
    index('external_sessions_run_created_idx').on(
      table.runId,
      table.createdAt,
      bytewise(table.id),
    ),
    index('external_sessions_run_provider_created_idx').on(
      table.runId,
      table.provider,
      table.createdAt,
      bytewise(table.id),
    ),
  ],
);

export const approvals = pgTable(
  'approvals',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    scope: text('scope').notNull(),
    fingerprint: text('fingerprint').notNull(),
    status: approvalStatus('status').notNull(),
    createdAt: instant('created_at').notNull(),
    expiresAt: instant('expires_at').notNull(),
    consumedAt: instant('consumed_at'),
  },
  (table) => [
    index('approvals_run_created_idx').on(
      table.runId,
      table.createdAt,
      bytewise(table.id),
    ),
    index('approvals_run_status_created_idx').on(
      table.runId,
      table.status,
      table.createdAt,
      bytewise(table.id),
    ),
  ],
);

export const inboxMessages = pgTable(
  'inbox_messages',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    stepRunId: text('step_run_id').references(() => stepRuns.id, {
      onDelete: 'set null',
    }),
    status: inboxStatus('status').notNull(),
    body: json('body').notNull(),
    reply: json('reply'),
    createdAt: instant('created_at').notNull(),
    repliedAt: instant('replied_at'),
  },
  (table) => [
    index('inbox_messages_pending_idx')
      .on(table.runId, table.createdAt, bytewise(table.id))
      .where(sql`${table.status} = 'pending'`),
    index('inbox_messages_run_created_idx').on(
      table.runId,
      table.createdAt,
      bytewise(table.id),
    ),
    index('inbox_messages_run_status_created_idx').on(
      table.runId,
      table.status,
      table.createdAt,
      bytewise(table.id),
    ),
  ],
);

export const domainEvents = pgTable(
  'domain_events',
  {
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    eventId: text('event_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    sequence: bigint('sequence', { mode: 'number' }).notNull(),
    type: text('type').notNull(),
    payload: json('payload'),
    occurredAt: instant('occurred_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.runId, table.eventId] }),
    unique('domain_events_run_sequence_unique').on(table.runId, table.sequence),
    check('domain_events_sequence_nonnegative', sql`${table.sequence} >= 0`),
    check(
      'domain_events_sequence_safe_integer',
      sql`${table.sequence} <= 9007199254740991`,
    ),
    index('domain_events_order_idx').on(table.runId, table.sequence),
  ],
);

export const runEventSequences = pgTable(
  'run_event_sequences',
  {
    runId: text('run_id')
      .primaryKey()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    nextSequence: bigint('next_sequence', { mode: 'number' })
      .notNull()
      .default(1),
  },
  (table) => [
    check('run_event_sequences_next_positive', sql`${table.nextSequence} > 0`),
    check(
      'run_event_sequences_next_safe_integer',
      sql`${table.nextSequence} <= 9007199254740992`,
    ),
  ],
);

export const artifacts = pgTable(
  'artifacts',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    stepRunId: text('step_run_id').references(() => stepRuns.id, {
      onDelete: 'set null',
    }),
    key: text('key').notNull(),
    mediaType: text('media_type'),
    sizeBytes: bigint('size_bytes', { mode: 'number' }),
    digest: text('digest').notNull(),
    uri: text('uri'),
    retentionClass: text('retention_class'),
    createdAt: instant('created_at').notNull(),
    cleanupAt: instant('cleanup_at'),
    deletedAt: instant('deleted_at'),
    deletionReason: text('deletion_reason'),
    deletionState: text('deletion_state'),
    deletionRequestedAt: instant('deletion_requested_at'),
    writeLeaseId: text('write_lease_id'),
    writeLeaseExpiresAt: instant('write_lease_expires_at'),
    manifestVersion: text('manifest_version'),
  },
  (table) => [
    unique('artifacts_run_key_unique').on(table.runId, table.key),
    check(
      'artifacts_size_nonnegative',
      sql`${table.sizeBytes} is null or ${table.sizeBytes} >= 0`,
    ),
    check(
      'artifacts_size_safe_integer',
      sql`${table.sizeBytes} is null or ${table.sizeBytes} <= 9007199254740991`,
    ),
    index('artifacts_cleanup_idx')
      .on(table.cleanupAt)
      .where(
        sql`${table.cleanupAt} is not null and ${table.deletedAt} is null and ${table.manifestVersion} = 'artifact-manifest-v1' and ${table.deletionState} in ('active', 'pending')`,
      ),
    index('artifacts_run_key_scan_idx').on(table.runId, bytewise(table.key)),
    index('artifacts_run_created_idx').on(
      table.runId,
      table.createdAt,
      bytewise(table.id),
    ),
  ],
);

export const artifactCapabilityQuotas = pgTable(
  'artifact_capability_quotas',
  {
    purpose: text('purpose').notNull(),
    audience: text('audience').notNull(),
    nonce: text('nonce').notNull(),
    fingerprint: text('fingerprint').notNull(),
    notBefore: instant('not_before').notNull(),
    expiresAt: instant('expires_at').notNull(),
    calls: bigint('calls', { mode: 'number' }).notNull(),
    cumulativeBytes: bigint('cumulative_bytes', { mode: 'number' }).notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.purpose, table.audience, table.nonce] }),
    check('artifact_capability_quota_calls_positive', sql`${table.calls} > 0`),
    check(
      'artifact_capability_quota_calls_safe_integer',
      sql`${table.calls} <= 9007199254740991`,
    ),
    check(
      'artifact_capability_quota_bytes_nonnegative',
      sql`${table.cumulativeBytes} >= 0`,
    ),
    check(
      'artifact_capability_quota_bytes_safe_integer',
      sql`${table.cumulativeBytes} <= 9007199254740991`,
    ),
    check(
      'artifact_capability_quota_window',
      sql`${table.expiresAt} > ${table.notBefore}`,
    ),
    index('artifact_capability_quotas_expiry_idx').on(table.expiresAt),
  ],
);

export const artifactCleanupLeases = pgTable('artifact_cleanup_leases', {
  name: text('name').primaryKey(),
  owner: text('owner').notNull(),
  expiresAt: instant('expires_at').notNull(),
  updatedAt: instant('updated_at').notNull(),
});

export const usageRecords = pgTable(
  'usage_records',
  {
    idempotencyId: text('idempotency_id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    stepRunId: text('step_run_id').references(() => stepRuns.id, {
      onDelete: 'set null',
    }),
    model: text('model').notNull(),
    pricingVersion: text('pricing_version')
      .notNull()
      .default('legacy-pricing-v0'),
    inputTokens: bigint('input_tokens', { mode: 'number' }).notNull(),
    outputTokens: bigint('output_tokens', { mode: 'number' }).notNull(),
    cacheReadInputTokens: bigint('cache_read_input_tokens', {
      mode: 'number',
    })
      .notNull()
      .default(0),
    cacheCreation5mInputTokens: bigint('cache_creation_5m_input_tokens', {
      mode: 'number',
    })
      .notNull()
      .default(0),
    cacheCreation1hInputTokens: bigint('cache_creation_1h_input_tokens', {
      mode: 'number',
    })
      .notNull()
      .default(0),
    runtimeMs: bigint('runtime_ms', { mode: 'number' }).notNull(),
    microdollars: bigint('microdollars', { mode: 'number' }).notNull(),
    recordedAt: instant('recorded_at').notNull(),
  },
  (table) => [
    check('usage_input_nonnegative', sql`${table.inputTokens} >= 0`),
    check(
      'usage_input_safe_integer',
      sql`${table.inputTokens} <= 9007199254740991`,
    ),
    check('usage_output_nonnegative', sql`${table.outputTokens} >= 0`),
    check(
      'usage_output_safe_integer',
      sql`${table.outputTokens} <= 9007199254740991`,
    ),
    check(
      'usage_cache_read_nonnegative',
      sql`${table.cacheReadInputTokens} >= 0`,
    ),
    check(
      'usage_cache_read_safe_integer',
      sql`${table.cacheReadInputTokens} <= 9007199254740991`,
    ),
    check(
      'usage_cache_creation_5m_nonnegative',
      sql`${table.cacheCreation5mInputTokens} >= 0`,
    ),
    check(
      'usage_cache_creation_5m_safe_integer',
      sql`${table.cacheCreation5mInputTokens} <= 9007199254740991`,
    ),
    check(
      'usage_cache_creation_1h_nonnegative',
      sql`${table.cacheCreation1hInputTokens} >= 0`,
    ),
    check(
      'usage_cache_creation_1h_safe_integer',
      sql`${table.cacheCreation1hInputTokens} <= 9007199254740991`,
    ),
    check('usage_runtime_nonnegative', sql`${table.runtimeMs} >= 0`),
    check(
      'usage_runtime_safe_integer',
      sql`${table.runtimeMs} <= 9007199254740991`,
    ),
    check('usage_cost_nonnegative', sql`${table.microdollars} >= 0`),
    check(
      'usage_cost_safe_integer',
      sql`${table.microdollars} <= 9007199254740991`,
    ),
    index('usage_records_run_recorded_idx').on(
      table.runId,
      table.recordedAt,
      bytewise(table.idempotencyId),
    ),
  ],
);

export const webhookReceipts = pgTable(
  'webhook_receipts',
  {
    source: text('source').notNull(),
    deliveryId: text('delivery_id').notNull(),
    fingerprint: text('fingerprint').notNull(),
    claimToken: text('claim_token').notNull(),
    receivedAt: instant('received_at').notNull(),
    expiresAt: instant('expires_at').notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.source, table.deliveryId] }),
    index('webhook_receipts_expiry_idx').on(table.expiresAt),
  ],
);

export const goalCriteria = pgTable(
  'goal_criteria',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    ordinal: integer('ordinal').notNull(),
    description: text('description').notNull(),
    definition: json('definition').notNull(),
    status: goalStatus('status').notNull(),
    createdAt: instant('created_at').notNull(),
  },
  (table) => [
    unique('goal_criteria_run_ordinal_unique').on(table.runId, table.ordinal),
    check('goal_criteria_ordinal_nonnegative', sql`${table.ordinal} >= 0`),
  ],
);

export const goalProgress = pgTable(
  'goal_progress',
  {
    id: text('id').primaryKey(),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    criterionId: text('criterion_id').references(() => goalCriteria.id, {
      onDelete: 'cascade',
    }),
    step: integer('step').notNull(),
    status: goalStatus('status').notNull(),
    detail: text('detail'),
    payload: json('payload'),
    recordedAt: instant('recorded_at').notNull(),
  },
  (table) => [
    check(
      'goal_progress_step_between_1_and_3',
      sql`${table.step} between 1 and 3`,
    ),
    index('goal_progress_order_idx').on(
      table.runId,
      table.recordedAt,
      bytewise(table.id),
    ),
  ],
);

export const backlogs = pgTable(
  'backlogs',
  {
    id: text('id').primaryKey(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    status: backlogStatus('status').notNull(),
    revision: integer('revision').notNull().default(0),
    pausedReason: text('paused_reason'),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    index('backlogs_project_order_idx').on(
      table.projectId,
      table.createdAt,
      bytewise(table.id),
    ),
  ],
);

export const backlogItems = pgTable(
  'backlog_items',
  {
    id: text('id').primaryKey(),
    backlogId: text('backlog_id')
      .notNull()
      .references(() => backlogs.id, { onDelete: 'cascade' }),
    ordinal: integer('ordinal').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull(),
    status: backlogItemStatus('status').notNull(),
    attempts: jsonb('attempts')
      .$type<readonly string[]>()
      .notNull()
      .default([]),
    // One run per item, and one item per run: the second constraint is what
    // makes a racing dispatch produce one run instead of two.
    runId: text('run_id').references(() => workflowRuns.id, {
      onDelete: 'set null',
    }),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    unique('backlog_items_backlog_ordinal_unique').on(
      table.backlogId,
      table.ordinal,
    ),
    unique('backlog_items_run_unique').on(table.runId),
    check('backlog_items_ordinal_positive', sql`${table.ordinal} >= 1`),
  ],
);

export const publicationRecords = pgTable(
  'publication_records',
  {
    key: text('publication_key').primaryKey(),
    bindingKey: text('binding_key').notNull(),
    projectId: text('project_id')
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    runId: text('run_id')
      .notNull()
      .references(() => workflowRuns.id, { onDelete: 'cascade' }),
    repositoryId: bigint('repository_id', { mode: 'number' }).notNull(),
    manifestDigest: text('manifest_digest').notNull(),
    policyDigest: text('policy_digest').notNull(),
    baseSha: text('base_sha').notNull(),
    branch: text('branch').notNull(),
    phase: text('phase').notNull(),
    blobShas: jsonb('blob_shas').$type<Record<string, string>>(),
    treeSha: text('tree_sha'),
    commitSha: text('commit_sha'),
    pullRequestNumber: bigint('pull_request_number', { mode: 'number' }),
    pullRequestUrl: text('pull_request_url'),
    draft: boolean('draft'),
    errorCode: text('error_code'),
    revision: bigint('revision', { mode: 'number' }).notNull(),
    createdAt: instant('created_at').notNull(),
    updatedAt: instant('updated_at').notNull(),
  },
  (table) => [
    unique('publication_records_binding_key_unique').on(table.bindingKey),
    check(
      'publication_records_repository_id_positive',
      sql`${table.repositoryId} > 0`,
    ),
    check(
      'publication_records_repository_id_safe',
      sql`${table.repositoryId} <= 9007199254740991`,
    ),
    check('publication_records_revision_positive', sql`${table.revision} > 0`),
    check(
      'publication_records_revision_safe',
      sql`${table.revision} <= 9007199254740991`,
    ),
    check(
      'publication_records_phase_valid',
      sql`${table.phase} in ('claimed','blobs_created','tree_created','commit_created','ref_created','pr_created','succeeded','cancelled','failed')`,
    ),
    check(
      'publication_records_key_digest',
      sql`${table.key} ~ '^[0-9a-f]{64}$' and ${table.bindingKey} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'publication_records_manifest_policy_digests',
      sql`${table.manifestDigest} ~ '^[0-9a-f]{64}$' and ${table.policyDigest} ~ '^[0-9a-f]{64}$'`,
    ),
    check(
      'publication_records_git_shas',
      sql`${table.baseSha} ~ '^[0-9a-f]{40}$' and (${table.treeSha} is null or ${table.treeSha} ~ '^[0-9a-f]{40}$') and (${table.commitSha} is null or ${table.commitSha} ~ '^[0-9a-f]{40}$')`,
    ),
    check(
      'publication_records_branch_namespace',
      sql`${table.branch} ~ '^agentos/[a-z0-9._-]{1,100}-[0-9a-f]{8}$'`,
    ),
    check(
      'publication_records_pull_request_shape',
      sql`(${table.pullRequestNumber} is null or ${table.pullRequestNumber} > 0) and (${table.draft} is null or ${table.draft} is true) and (${table.pullRequestUrl} is null or ${table.pullRequestUrl} like 'https://github.com/%')`,
    ),
    index('publication_records_run_idx').on(table.runId, table.createdAt),
  ],
);

export const publicationEvents = pgTable(
  'publication_events',
  {
    sequence: bigserial('sequence', { mode: 'number' }).primaryKey(),
    publicationKey: text('publication_key')
      .notNull()
      .references(() => publicationRecords.key, { onDelete: 'cascade' }),
    phase: text('phase').notNull(),
    at: instant('at').notNull(),
    details: jsonb('details')
      .$type<Record<string, string | number | boolean>>()
      .notNull(),
  },
  (table) => [
    index('publication_events_order_idx').on(
      table.publicationKey,
      table.sequence,
    ),
  ],
);
