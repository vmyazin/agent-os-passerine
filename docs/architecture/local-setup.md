# Local project setup

## Development storage

Run `npm run dev` for persistent data or `npm run dev:demo` for the disposable sample. The two stores are separate. Preview records do not transfer. The launcher uses loopback, sets the public URL to its actual port, and disables test seeding for persistent data.

For [Neon](../../README.md#use-neon), keep the same encryption and signing keys, local state directory and Git repositories across restarts. Back up those files separately because a database snapshot includes artifact metadata only. A failed database check stops startup. Review the target and back it up before applying the named migrations.

With no database configuration, PostgreSQL 16 runs under your account over a private Unix socket. The launcher uses the same query transport as the local browser trials. It stores the cluster in `postgres/`, repositories in `workspaces/`, artifacts in `state/` and local secrets in `keys.json` under `~/.passerine/dev` or `PASSERINE_DEV_DIR`. Use an owner-only directory outside version control. Keep the same PostgreSQL major version and restore the complete directory if keys are lost. Stop the server before copying. After an abrupt exit, check `pg_ctl -D ~/.passerine/dev/postgres status` and stop an orphaned instance with `pg_ctl -D ~/.passerine/dev/postgres -m fast -w stop` before restarting. Substitute your custom directory if set.

The private cluster starts with an empty project list. The starter allows `node --test`. Real planning and execution still require a connected provider. Set `AGENTOS_LOCAL_SUBSCRIPTIONS=1` before `npm run dev` to [discover local subscription clients](codex-subscription.md#local-discovery). External repositories need an authorized workspace root for execution. Use a separate state directory per concurrent development instance.

## Add a project

Select **+ Add project** in Projects or on the homepage when there are no projects. The chooser also opens at `/setup`.

- **Start from scratch** creates a local Git repository with a Node.js smoke test and opens the access review. Choose **Plan from a brief** to skip execution setup. To build, review the permissions and run the baseline.
- **Import existing project** inspects a GitHub repository or a local Git directory. Confirm the import to view the project. For local work, choose **Configure local execution** from the project page to review access.

**Advanced setup** lets you use a YAML file for a new project. For an existing project, open **Project settings → Advanced configuration**. Check the project, repository, branch, revision and changes in the preview before applying. If the branch has moved, review the new commit even when the YAML is unchanged.

**Settings** beside Sign Out manages providers, the default model and your personal timezone. Old links to `/configuration` redirect to Settings. Links with a project ID go directly to that project’s settings.

You can [generate a proposal](brief-to-alpha.md) from the brief and saved decisions before granting execution access. The memory preview keeps drafts, plans and saved API keys until restart.

## Before granting access

Set `AGENTOS_LOCAL_WORKSPACES_ROOT` to an existing absolute directory that contains the repositories you intend to use. For a disposable trial, use a new, empty directory. The server checks the canonical repository path against this root. A repository outside it can still be imported for inspection.

To use a repository that lives elsewhere, add its path after the root, separated by `:`. Restart the server after changing the value.

```sh
export AGENTOS_LOCAL_WORKSPACES_ROOT="$HOME/experiments:$HOME/dev/my-site"
```

A listed folder permits every repository inside it. A listed repository permits only that repository, at its canonical path. Prefer listing one repository to widening the folder. New starter repositories go in the first path. All paths must be absolute. A path that contains `:` cannot be listed.

Choose the test commands the worker may run. For the built-in starter, this setting allows the installed Node.js runtime to run its test suite.

```sh
export AGENTOS_TRUSTED_TEST_COMMANDS_JSON='{"node --test":{"executable":"node","arguments":["--test"]}}'
```

Guided setup recognizes `node --test`, `npm test` and `pnpm test` when the committed files suggest them and the deployment authorizes that exact executable and argument. A repository script cannot add a command to this list. An npm or pnpm test can execute arbitrary scripts defined in the repository. Review the commit before granting permission.

Inspection reads Git metadata and the committed package manifest. It shows detected instruction filenames, stack, revision and available agents. It runs no project scripts. Check the workspace and branch, select the agent and review its limits. A global model selection in **Settings** takes precedence. Setup never changes that selection. Subscription usage counts against the signed-in account's quota. Passerine cannot report remaining quota and never switches to paid API billing automatically.

## Limits by agent

Codex with ChatGPT and Claude Code use **Advanced limits**. Each project defaults to 10 distinct tasks per UTC day (1–100), 2 attempts per task (1–5) and 15 minutes of execution per attempt (1–60). A task may involve several model calls. An approved plan or delegated milestone allows one attempt per task. Proposal generation requires separate consent. A failed run stops its queue for review. The daily limit resets at midnight UTC. Resuming a run or retrying a backlog item uses another attempt. Replaying a completed step does not. Waiting for approval is excluded from execution time.

Metered agents require positive dollar limits per task and per rolling 24 hours. They default to 60 minutes per attempt. Guided subscription setup stores zero API spend authority. Configure metered limits explicitly before switching such a project to API billing. Existing subscription projects without explicit limits use the defaults. Apply migration `0029_subscription_sessions` before updating the worker so subscription sessions keep their exclusive project lease without reserving money.

## What confirmation does

**Run baseline and configure** authorizes a baseline test on a temporary copy of the reviewed commit. The server uses the local snapshot adapter and runs the selected test without network access, credentials or dependency installation. The launcher requires macOS sandbox-exec or Linux Bubblewrap at the system path. Package manager tests require a supported npm, pnpm or Corepack installation alongside Node.js and cached tooling. The test has 30 seconds. A missing sandbox, failed check or changed revision prevents setup. Commit fixes and inspect again.

A passing baseline saves the project's first configuration. Start work separately from the project page. The default feature pipeline uses specification, implementation and sealed verification. Existing per-feature approval and scoped delegation rules still apply. The baseline only checks the starting revision. The verifier checks proposed changes separately.

## Local limitations

- The guided path supports small text-only repositories with a local branch and a Git directory. It excludes symlinks, submodules, binary files, linked worktrees and unsupported source sizes. Working-tree edits never enter the pinned snapshot.
- Projects with dependencies, development dependencies or optional dependencies must commit `pnpm-lock.yaml` because verification uses a frozen pnpm install with lifecycle scripts disabled. A package-lock.json file alone cannot satisfy that requirement. The baseline still needs to run without installed dependencies.
- A memory preview can inspect, run a baseline and save settings temporarily. It cannot dispatch durable work. Use `npm run dev` and configure a durable project there.
- Automated tests use temporary Git repositories and synthetic provider availability. A real run requires the selected provider's credentials or a supported signed-in client.
