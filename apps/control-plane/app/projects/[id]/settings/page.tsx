import { notFound } from 'next/navigation';
import { stringify } from 'yaml';
import {
  defaultSubscriptionLimits,
  MAX_AGENT_OS_CONFIG_SOURCE_BYTES,
  parseAgentOsConfig,
  SUBSCRIPTION_MODELS,
  type AgentOsConfig,
} from '@agentos/core';
import { controlPlaneService } from '../../../../src/application/runtime';
import {
  ServiceError,
  type RunModelOption,
} from '../../../../src/application/control-plane-service';
import { requirePageSession } from '../../../../src/auth/page-session';
import { ProjectConfigurationEditor } from '../../../../src/ui/configuration-editor';
import {
  redactConfigurationForDisplay,
  REDACTED_VALUE,
} from '../../../../src/ui/redact-configuration';
import { PageToolbar } from '../../../../src/ui/page-toolbar';

export const dynamic = 'force-dynamic';

function RunSettings({
  config,
  options,
  override,
}: {
  config: AgentOsConfig;
  options: readonly RunModelOption[];
  override: RunModelOption | undefined;
}) {
  const models = override
    ? [override]
    : Object.values(config.agents).map((agent) => config.models[agent.model]!);
  const labels = new Set(
    models.map(
      (model) =>
        options.find(
          (option) =>
            option.provider === model.provider &&
            (option.subscriptionStatus || option.model === model.model),
        )?.label ?? model.provider + ' / ' + model.model,
    ),
  );
  const usesSubscription = (provider: string) =>
    SUBSCRIPTION_MODELS.some((m) => m.providerId === provider);
  const repository = config.project.localPath ?? config.project.repository;
  const shortName = repository
    ?.split('/')
    .filter(Boolean)
    .at(-1)
    ?.replace(/\.git$/, '');
  const { budgets, policies } = config;
  const subscription = budgets.subscription ?? defaultSubscriptionLimits;
  const commands = config.verification?.trustedTestCommands;
  return (
    <dl className="project-facts">
      <div>
        <dt>Agent</dt>
        <dd>
          <strong>{[...labels].join(', ') || 'No agents configured'}</strong>
          {' · '}
          {override ? (
            <a href="/settings#run-model-settings">Global override</a>
          ) : (
            'Project default'
          )}
          {override && !override.available && (
            <p>
              <a href="/settings#connections">Connection unavailable</a>
            </p>
          )}
        </dd>
      </div>
      <div>
        <dt>Repository</dt>
        <dd>
          {repository ? (
            <details>
              <summary>
                {shortName || repository}{' '}
                <span className="branch-name">
                  {config.project.defaultBranch}
                </span>
              </summary>
              <p>
                <code>{repository}</code>
              </p>
            </details>
          ) : (
            'Unbound'
          )}
        </dd>
      </div>
      <div>
        <dt>Test commands</dt>
        <dd>
          {commands?.length
            ? commands.map((command) => <code key={command}>{command}</code>)
            : 'No project commands specified'}
        </dd>
      </div>
      <div>
        <dt>Limits</dt>
        <dd>
          {models.some((m) => usesSubscription(m.provider)) && (
            <p>
              {subscription.tasksPerDay} tasks per day ·{' '}
              {subscription.attemptsPerTask} attempts per task ·{' '}
              {subscription.minutesPerAttempt} min per attempt
            </p>
          )}
          {models.some((m) => !usesSubscription(m.provider)) && (
            <p>
              ${budgets.workflowMicrodollars / 1e6} per run · $
              {budgets.dailyMicrodollars / 1e6} per day ·{' '}
              {budgets.minutesPerAttempt ?? 60} min per attempt
            </p>
          )}
          <p className="settings-preview">
            Concurrent runs · {budgets.concurrency}
          </p>
        </dd>
      </div>
      <div>
        <dt>Permissions</dt>
        <dd>
          <details>
            <summary>
              {policies.protectedPaths.length} protected paths · Binary files{' '}
              {policies.allowBinary ? 'allowed' : 'blocked'} · Symlinks{' '}
              {policies.allowSymlinks ? 'allowed' : 'blocked'}
            </summary>
            <p>
              Maximum file size ·{' '}
              {policies.maxFileBytes.toLocaleString('en-US')} bytes
            </p>
            <p>
              Protected paths · {policies.protectedPaths.join(', ') || 'None'}
            </p>
            <p>
              Tools · Allow {policies.tools.allow.join(', ') || 'none'} · Deny{' '}
              {policies.tools.deny.join(', ') || 'none'}
            </p>
            <p>
              MCP · Allow {policies.mcp.allow.join(', ') || 'none'} · Deny{' '}
              {policies.mcp.deny.join(', ') || 'none'}
            </p>
          </details>
        </dd>
      </div>
    </dl>
  );
}

export default async function ProjectSettingsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ edit?: string; updated?: string }>;
}) {
  await requirePageSession();
  const { id } = await params;
  const { edit, updated } = await searchParams;
  const service = controlPlaneService();
  const project = await service.getProjectDetail(id).catch((error: unknown) => {
    if (error instanceof ServiceError && error.code === 'project_not_found')
      notFound();
    throw error;
  });
  const [{ active }, models] = await Promise.all([
    service.getConfiguration(true, { projectId: project.id }),
    service.getRunModelSettings(),
  ]);
  const config = active?.canonicalConfig
    ? parseAgentOsConfig(JSON.parse(active.canonicalConfig))
    : undefined;
  // Only the masked representation can cross the server/client boundary.
  const source = active?.canonicalConfig
    ? stringify(
        JSON.parse(redactConfigurationForDisplay(active.canonicalConfig)),
      )
    : '';
  const editable =
    source.includes(REDACTED_VALUE) ||
    Buffer.byteLength(source) > MAX_AGENT_OS_CONFIG_SOURCE_BYTES
      ? ''
      : source;
  return (
    <div className="page-stack settings-page">
      <a
        className="settings-back"
        href={'/projects/' + encodeURIComponent(project.id)}
      >
        ← Back to project
      </a>
      <PageToolbar title={project.name} titleId="project-settings-title" />
      {updated === '1' && active && (
        <p role="status" className="notice">
          Configuration saved. Revision {active.revision} is active.
        </p>
      )}
      <section className="settings-panel">
        <h2>Project settings</h2>
        {config ? (
          <RunSettings
            config={config}
            options={models.options}
            override={models.options.find((m) => m.id === models.selectedId)}
          />
        ) : (
          <p>
            No configuration applied.{' '}
            <a href={'/setup?projectId=' + encodeURIComponent(project.id)}>
              Configure this project
            </a>
          </p>
        )}
      </section>
      <details
        className="settings-panel advanced-config"
        id="advanced"
        open={edit === '1'}
      >
        <summary>Advanced configuration</summary>
        <div className="editor-stack">
          {active && (
            <>
              <p>
                Revision {active.revision} · Digest <code>{active.digest}</code>
              </p>
              <details>
                <summary>View redacted source</summary>
                <pre
                  className="configuration"
                  aria-label="Redacted configuration YAML"
                >
                  <code>{source}</code>
                </pre>
              </details>
            </>
          )}
          <ProjectConfigurationEditor
            projectId={project.id}
            initialYaml={editable}
            initiallyOpen={edit === '1'}
          />
        </div>
      </details>
    </div>
  );
}
