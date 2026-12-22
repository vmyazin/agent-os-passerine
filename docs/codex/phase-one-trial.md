# Three-project delivery trial

On 2026-12-21 the approved ChatGPT run delivered six local branches across three disposable Git repositories. The run started at 01:43:21 UTC−03:00. The trial ran against the implementation later committed as `3500cff` and `75c0e40` on top of `19ebb91`. The worker was Codex CLI 0.177.1 on macOS. No private source, remote publication or API key was used. The temporary repositories and database were removed at exit.

## What happened

Each project started with a working HTML counter. Task one replaced “Ready” with the project name. Task two changed the button background from navy to coral while preserving the first change. Each grant covered one file per task, a required string, one attempt, the exact test command `node --test`, the selected agent, the revision and its verified descendants, a $10 accounting ceiling per task and a one-hour expiry. The worker proposed edits. The trusted verifier ran the project tests and a sealed acceptance check before local publication.

| Project | First delivery | Second delivery | Elapsed at second delivery |
| ------- | -------------- | --------------- | -------------------------: |
| Maple   | `62b6325474f8` | `57c4f46fd773`  |                   31.370 s |
| Cedar   | `4b606169c4e5` | `475eb6494b6f`  |                   33.007 s |
| Orchid  | `0a9d37c9a02f` | `a594c78dffc1`  |                   68.957 s |

- Two active slots. Orchid waited and its second task stayed pending. The other two queues finished before the decision at 33.064 seconds. The dispatcher closed and a fresh dispatcher and workflow composition resumed Orchid from persisted records.
- Six of six tasks passed on their first live attempt. Total elapsed time was 69.012 seconds. Every second commit had the first as its parent. Each repository had two new branches. Each original checkout retained its HEAD and a clean status.
- The CLI reported 374,234 input and 1,910 output tokens in aggregate. Subscription allowance remaining and dollar value are unknown. No metered fallback was requested.
- The harness used the scheduler's approval-wait primitive before invoking the held workflow and persisted a synthetic decision. The restart was in-process. This measures elapsed blocking time, not human effort or a machine crash. Actual approval consumption, restart recovery, cancellation, duplicates, lost handoffs and uncertain publication have separate automated coverage. The six live calls covered implementation under fixed checks. They do not establish reliability on arbitrary repositories or every agent role.

## Reproduce without spending quota

Use Node.js 24, pnpm, Git and PostgreSQL 16 with `initdb` and `pg_ctl` on PATH. From the worktree run `node scripts/phase-one-trial.mjs --fixture`. It creates an owner-only temporary directory and a private PostgreSQL socket, applies migrations and uses the local workflow, filesystem artifacts, database repositories and Git publisher. A direct test database driver replaces the hosted HTTP connection. The signed-in worker is replaced by [a fixture](../../packages/adapters/scripts/trial-cli.mjs).

The fixture deliberately removes the button handler while reporting a pass. Verification rejects that attempt and no branch is created. The harness retries with fresh authority, checks both attempt IDs and completes all six tasks in seven calls. It also reads the published HTML through the review adapter, checks verification status and exercises feedback replay, conflicting edits and a new supervised run pinned to the reviewed commit with the updated project memory. The current fixture dispatches that follow-up, approves its specification and verifies a larger button on the third branch. A second request pauses at the three-delivery limit. The fixture fast-forwards the disposable default branch, resumes and verifies rounded corners on a fourth branch. The supervised changes bring the synthetic total to eleven CLI calls. This merge happens only inside the disposable test.

See the [trial assertions](../../packages/adapters/scripts/phase-one.test.mjs) and [launcher](../../scripts/phase-one-trial.mjs). Local console captures for this worktree are `.turbo/trial-live.log` and `.turbo/trial.log`. The live authorization was exhausted. A fresh live run needs new permission for both source access and subscription usage.
