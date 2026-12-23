import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';

import { LocalSetupApproval } from './local-setup';
import { SetupWizard } from './setup-wizard';
import { StartRunForm } from './start-run-form';

describe('local setup entry points', () => {
  it('opens on the repository picker with advanced setup collapsed', () => {
    const html = renderToStaticMarkup(<SetupWizard />);
    expect(html).toContain('Start from scratch');
    expect(html).toContain('Import existing project');
    expect(html).toContain('Advanced setup');
    expect(html.match(/<button[^>]+disabled/g)).toHaveLength(2);
    expect(html).not.toContain('New project name');
    expect(html).not.toContain('Repository path');
    expect(html).not.toContain('Start goal run');
    expect(html).not.toContain('Configuration YAML');
  });
  it('shows the unavailable global agent, required sign-in and unrun baseline instead of a paid replacement', () => {
    const html = renderToStaticMarkup(
      <LocalSetupApproval
        onConfigured={() => {}}
        review={{
          defaultSubscriptionLimits: {
            tasksPerDay: 10,
            attemptsPerTask: 2,
            minutesPerAttempt: 15,
          },
          name: 'demo',
          projectId: 'demo',
          localPath: '/work/demo',
          revision: 'a'.repeat(40),
          defaultBranch: 'main',
          fileCount: 3,
          instructions: ['AGENTS.md'],
          stack: ['Node.js'],
          commands: ['node --test'],
          permittedCommands: ['node --test'],
          baseline: 'not run',
          preview: true,
          missingExecutorRequirements: ['DATABASE_URL'],
          agents: {
            selectedId: 'codex/chatgpt',
            options: [
              {
                id: 'codex/chatgpt',
                label: 'Codex',
                provider: 'codex',
                providerLabel: 'OpenAI',
                model: 'codex-default',
                subscriptionStatus: 'login_required',
                available: false,
              },
              {
                id: 'anthropic/claude-haiku-4-5',
                provider: 'anthropic',
                label: 'Haiku',
                providerLabel: 'Anthropic',
                model: 'claude-haiku',
                available: true,
              },
            ],
          },
        }}
      />,
    );
    expect(html).toContain('No agent available');
    expect(html).toContain('Advanced limits');
    expect(html).not.toContain('Budget per task');
    expect(html).toContain('Preview only');
    expect(html).toContain('DATABASE_URL');
    expect(html).toContain('Sign in');
    expect(html).toContain('not run');
    expect(html).toContain('AGENTS.md');
    expect(html).toContain('href="/settings#run-model-settings"');
    expect(html).toContain('href="/settings#connections"');
    expect(html).toMatch(
      /<button[^>]*disabled[^>]*>Run baseline and configure/,
    );
  });
  it('keeps goal starts out of advanced configuration', () => {
    const html = renderToStaticMarkup(<SetupWizard advanced />);
    expect(html).toContain('Start feature run');
    expect(html).not.toContain('Start goal run');
    expect(html).not.toContain('>Goal<');
  });
  it('links unconfigured projects to their own setup review', () => {
    const html = renderToStaticMarkup(
      <StartRunForm configured={false} projectId="demo" />,
    );
    expect(html).toContain('/setup?projectId=demo');
    expect(html).toContain('Configure local execution');
  });
});
