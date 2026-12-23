# Agent OS Passerine

Passerine lets one operator delegate feature work across Git projects, answer questions and review tested revisions from **Home**. Start with a brief for a small offline app, or write the tasks yourself. Review the proposed outcomes and limits once, then check the results against the delivered commit.

## Try Home without credentials

Use Git, Node.js 24+ and pnpm 11.12.0. From the repository root, run the following commands.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
npm run dev
```

On Linux, the preview renderer needs permission to create user namespaces for Chromium’s sandbox. The [CI workflow](.github/workflows/ci.yml) shows the per-executable AppArmor setup on Ubuntu 24.04.

Open [Home on port 3271](http://localhost:3271/auth/local?returnTo=/) and choose **Load sample project**. Find the failed task, open an approval, then try **Test this flow** on the focus counter. Compare the two sample revisions on desktop and mobile.

To plan with a real agent, open **Settings** and select a connected subscription or metered API model. Open a project, choose **Plan from a brief** and describe the outcome. **Generate proposal** saves the brief and sends one request to the named agent. If the agent asks a question, **Continue** saves your answer and requests the next response. **Save draft** and **Save for later** use no quota. You can do this before setting up a worker or running any tests.

The preview uses an in-memory store. **Request a change** creates a paused task. This preview cannot execute it. Restarting clears the records. Repositories created under `.turbo/preview-workspaces` stay on disk. Stop the server before running another Next.js development server in the same checkout.

## Try a complete delivery without spending quota

Install PostgreSQL 16 with `initdb` and `pg_ctl` on your PATH. Run as a regular user with Chromium installed as above.

```sh
pnpm test:supervision
```

This runs a temporary server on port 3283, a private PostgreSQL cluster and a real Git publication workflow. Synthetic Codex and Claude Code clients exercise the switch without provider sign-ins. The browser tests a counter, requests a change, saves a decision, switches workers, resumes the task, approves the specification and compares the resulting commit. Find the screenshots in `.turbo/supervision/`. The trial removes its database and repositories on exit.

For concurrent delivery, failure recovery and repeated feedback after a merge, run `node scripts/phase-one-trial.mjs --fixture`. See the [trial record](docs/codex/phase-one-trial.md) for the separate six-task ChatGPT exercise.

## Try brief-to-alpha delivery

With the same local prerequisites, run `pnpm test:alpha`. The browser starts an invoice tracker from a brief, then adds an unfinished filter to an existing task list. It also tries an incorrect total hidden behind a passing text check. Inspect `.turbo/alpha/proposal.png`, `checks.png` and `existing.png`. The trial uses port 3293, disposable Git repositories, PostgreSQL and synthetic clients. See the [trial results](docs/codex/phase-three-trial.md) for the separate subscription evaluation.

For a build, use a verified local project and select a Codex or Claude Code subscription. Choose **Plan from a brief**. Check **What gets shared?** before requesting a proposal. Review the examples, exclusions, tasks, permitted file and execution limits before **Approve and start**. Approval starts the first task immediately. Follow the current step on the project page or Home. Return to Home for questions, screenshots, failed checks and hands-on testing. Acceptance leaves merging and deployment to you.

[Brief-to-alpha delivery](docs/architecture/brief-to-alpha.md) currently targets a self-contained root `index.html`. Use the manual workflow for metered builds, frameworks or multi-file changes.

## Run your own projects

1. Follow [local setup](docs/architecture/local-setup.md). Use a private machine and a Neon-compatible database. The normal runtime uses the Neon HTTP driver. The disposable trial supplies its own local transport.
2. Create a private `.env.local` in the repository root using [.env.example](.env.example) as a reference. Set `AGENTOS_PUBLIC_URL=http://127.0.0.1:3010`, a random session secret of at least 32 bytes, `AGENTOS_REPOSITORY=neon` and `DATABASE_URL`. Set absolute workspace and persistent state directories, the trusted command map, registry hosts, ownership secret, runtime handle key and separate signing keys for artifacts, publication and test reports. Empty key lists are placeholders. For the starter repository, authorize `node --test` as shown in the setup guide.
3. Choose [Codex with ChatGPT](docs/architecture/codex-subscription.md), [Claude Code](docs/architecture/claude-subscription.md) or a configured metered API model. Confirm paid usage credits are disabled before enabling Claude Code. For subscriptions, **Advanced limits** defaults to 10 distinct tasks per project per UTC day, 2 attempts per task and 15 minutes per attempt. Delegating a plan authorizes one attempt per task. API models use per-task and daily dollar caps. Subscription failures stop the run. Switching a global subscription selection to a metered model or project defaults requires confirmation. Google subscription execution remains unavailable.
4. Back up the intended database and verify the URL. Link the file once if the app has no existing environment file. The migration command explicitly loads the root file. Next.js reads the app link.

```sh
ln -s ../../.env.local apps/control-plane/.env.local
pnpm turbo run build --filter=@agentos/adapters
node --env-file=.env.local node_modules/drizzle-kit/bin.cjs migrate
pnpm --filter @agentos/control-plane dev --hostname 127.0.0.1 --port 3010
```

Open [local sign-in](http://127.0.0.1:3010/auth/local?returnTo=/projects). Select **+ Add project** on Projects or the empty homepage. Choose **Start from scratch** to create a local project or **Import existing project** to inspect a repository. Enter the path manually or use the folder picker on macOS. [Import](docs/architecture/project-sources.md) grants inspection only. For an imported local project, choose **Configure local execution** on its project page. Review the source, test command, agent and execution limits before **Run baseline and configure**. The baseline requires macOS sandbox-exec or Linux Bubblewrap. Start a feature or backlog separately. Local publication creates a branch without pushing. GitHub draft pull requests require separate GitHub App configuration. You decide when to merge and deploy.

## Supervise work

- By default two projects can work concurrently, one task per project. An approval wait frees a slot. Open questions and approvals remain visible as other projects progress.
- **Project memory** goes to workers on new feature runs. Keep secrets out of it. In-flight runs retain their original inputs. A scoped milestone grant pins its own model.
- Home reviews self-contained root `index.html` deliveries up to 512 KiB in a local development session. Framework apps need the separate developer preview, which can run repository scripts on the host. Inspect verification evidence before accepting a delivery.
- A feedback task starts paused and points to the reviewed commit. At the default depth of three unmerged deliveries, merge the latest local delivery while preserving its commits and branch, then resume. See the [supervision guide](docs/architecture/supervision.md) for limitations.

## Development

Run `pnpm turbo run build --filter=@agentos/adapters` before typechecking a fresh checkout. Use `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm db:check` and `pnpm test:e2e`. The last command builds with temporary auth settings and runs the memory-backed browser suite on port 3107. For persistence checks, point `TEST_DATABASE_URL` at a disposable PostgreSQL database and run `pnpm test:integration`.

See the [vision](docs/vision.md), [roadmap](docs/roadmap.md), [architecture](docs/architecture/README.md), [workflow runbook](docs/architecture/durable-feature-workflow.md) and [configuration examples](agentos/README.md).
