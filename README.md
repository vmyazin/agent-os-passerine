# Agent OS Passerine

Passerine coordinates feature work across Git projects for a single operator.
Set a task and its expected outcome, approve the work, then review independently
tested local branches or draft pull requests. Home collects decisions, failures,
milestones and reviewable deliveries.

Start with the [product vision](docs/vision.md), [roadmap](docs/roadmap.md),
[local setup](docs/architecture/local-setup.md) and [supervision guide](docs/architecture/supervision.md).
The [three-project trial](docs/codex/phase-one-trial.md) records what ran live.

## Quick start

Requires Node.js 24+ and pnpm 11.12.0.

### Local preview without cloud credentials

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
npm run dev
```

Open [Home](http://localhost:3271/auth/local?returnTo=/) and select **Load
sample project**. The preview starts a development server with session-only
memory storage and an isolated workspace under `.turbo/preview-workspaces`.
The sample shows approvals, queues, an interactive focus counter and two
visual revisions. No paid agent starts. To run the end-to-end delivery fixture
with a disposable PostgreSQL database, see the [trial guide](docs/codex/phase-one-trial.md).

### Durable local projects

Use the normal control plane with `AGENTOS_REPOSITORY=neon`, the intended
`DATABASE_URL`, and the local executor settings in [.env.example](.env.example).
Back up the database and run `pnpm db:migrate`. Follow the [setup guide](docs/architecture/local-setup.md).
Choose [Codex with ChatGPT](docs/architecture/codex-subscription.md),
[Claude Code](docs/architecture/claude-subscription.md) or a supported API model.
Local Git publication creates branches without pushing.

For development, create a private `.env.local` in the repository root. Set
`AGENTOS_PUBLIC_URL=http://localhost:3010` and use a random session secret.
Link it once with `ln -s ../../.env.local apps/control-plane/.env.local`.
After building the packages run `pnpm --filter @agentos/control-plane dev --port 3010`.
The [local sign-in](http://localhost:3010/auth/local) is disabled in production.

Start with the [architecture overview](./docs/architecture/README.md), the
[durable workflow runbook](./docs/architecture/durable-feature-workflow.md),
and the [current build status](./docs/progress.md). Repository-owned agent,
environment, policy, budget, and pipeline definitions live under `agentos/`.

The system never merges or deploys code. The trusted publisher can create a local branch or a draft pull request. The operator reviews and merges the delivery manually.
