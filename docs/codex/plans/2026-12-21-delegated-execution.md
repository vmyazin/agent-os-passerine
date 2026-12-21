# Phase 1 implementation plan

Acceptance source: [Reliable delegated execution](../specs/2026-12-21-delegated-execution.md). Start with the scheduler because every agent and backlog depends on it. Each section is independently reviewable. A checked box requires its listed verification.

## Follow-up decision · 2026-12-21 · setup and trial

Sections 4 and 5 use `tests/e2e/supervision.spec.ts` for both the setup and review flows so they share a single memory server. The authorized live scope was three disposable repositories with six tasks. See [results and limits](../phase-one-trial.md). No live private repository run was authorized. The owner grant generates sealed acceptance tests from one path and required text per task. Arbitrary criteria stay on the existing supervised path.

## Follow-up decision · 2026-12-21

Section 2 uses the existing stable item primary key. A queue revision fences mutations and dispatch claims. Store the ordered list of run IDs on each task so retrying never discards history. A retry or skip of a failed item resumes its queue. Section 2 timestamp normalization belongs in the Drizzle instant decoder in A/persistence/schema.ts because offsets are parsed there before row mapping.

Section 3 reuses `RuntimeStartRequest` in D/ports.ts and the feature workflow's existing versioned outputs. A/kimi/provider.ts already owns materialization, cancellation and scoped artifact storage for the local process runtime. Dispatch the native CLI there and configure policy per run in A/trigger/production-handler.ts. No second checkout manager, session protocol or changes to A/local-direct/composition.ts are needed. Use pinned source files without Git credentials or a remote. C/application/control-plane-service.ts records the model choice for new feature runs. Missing Codex review output blocks publication in A/trigger/workflow.ts. The visible run model selector applies to all configured agent roles.

## File map

Ranges refer to local main at `0e140a7`. New files are named in the tasks. Paths below use A for `packages/adapters/src`, C for `apps/control-plane/src` and D for `packages/core/src`.

| Area                    | Existing targets                                                                                                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dispatch and recovery   | A/local-direct/dispatcher.ts:25-76,160-348,465-555, A/local-direct/approval-waiter.ts:53-156, C/application/runtime.ts:447-490,605-675,798-804                               |
| Tests and settings      | A/local-direct/dispatcher.test.ts:68-430, A/local-direct/approval-waiter.test.ts:16-236, C/application/executor-selection.test.ts:1-65, .env.example:24-35                   |
| Queue and transitions   | D/backlog.ts:1-137, D/persistence.ts:720-762, A/persistence/schema.ts:850-920, A/persistence/in-memory.ts:1845-1995, A/persistence/neon-repository.ts:2164-2360              |
| Application and task UI | C/application/control-plane-service.ts:1951-2173,2359-2622, C/ui/backlog-forms.tsx:1-251, apps/control-plane/app/projects/[id]/page.tsx:33-316                               |
| Agent and verification  | D/ports.ts:1-236, A/local-direct/composition.ts:65-160, A/trigger/production-handler.ts:900-1193, A/trigger/workflow.ts:2312-2947                                            |
| Setup and decisions     | C/application/setup-readiness.ts:1-385, C/ui/setup-wizard.tsx:126-1001, C/ui/start-run-form.tsx:17-265, C/application/control-plane-service.ts:1461-1620,1787-1950,2832-2955 |

**Do not modify** in this phase: generated wiki, previous migrations, unrelated user configuration, production secrets, deployment workflows, protected-path rules, GitHub merge permissions or historical approval evidence. The first slice changes only local scheduling, its tests, runtime wiring, settings and documentation. Keep existing approval decisions and database spend controls authoritative.

## 1. Schedule independent projects

- [x] Add blocked, concurrent, queued, cancelled and resumed cases to A/local-direct/{dispatcher,approval-waiter}.test.ts. Show failure against the existing queue, then pass with `pnpm --filter @agentos/adapters test src/local-direct`.
- [x] Add A/local-direct/project-scheduler.ts and wire dispatcher.ts and approval-waiter.ts. Reserve the project across waits, release global capacity during the wait and reacquire before continuing. Preserve duplicate delivery, retries, cancellation and drain behavior. Run `pnpm --filter @agentos/adapters typecheck` and `pnpm --filter @agentos/adapters test`.
- [x] Share the dispatcher across API and reconciliation in C/application/runtime.ts. Document AGENTOS_LOCAL_CONCURRENCY in .env.example. Cover reuse and invalid settings in C/application/executor-selection.test.ts. Rebuild with `pnpm --filter @agentos/adapters build` and run `pnpm --filter @agentos/control-plane test src/application`.
- [x] Exercise the three-project handoff with the actual local approval waiter and fake handlers. Verify the approval cannot be bypassed, capacity is bounded, and cleanup completes with `pnpm --filter @agentos/adapters test src/local-direct/approval-waiter.test.ts`. Smoke-test the local control plane on port 3271.

### 2026-12-21 verification record

The initial scheduler tests exposed nine failures on the old queue. The new tests cover three projects with two tasks each, an approval that must wait to regain capacity, and cancellation both during a wait and while rejoining the queue. The handlers are test doubles. The local approval waiter and in-memory repository are real implementations.

The uncached workspace lint, typecheck and test run passed with 1,501 tests and 42 database-dependent skips. The memory-only smoke server returned seeded data on the homepage, projects, runs, inbox and run detail. It did not call a model or publish a branch.

A separate PostgreSQL 16 trial on port 55471 in UTC passed 37 of 40 persistence tests. Both this branch and an unchanged checkout of `0e140a7` failed the same three comparisons for credentials, settings and preferences. They expect milliseconds (`.000Z`) and read microseconds (`.000000Z`). The default non-UTC database also exposed offset comparisons. The two Neon HTTP publication tests require a separate environment. This leaves the persistence prerequisite below open.

## 2. Make an ordered queue safe to edit and recover

- [x] Establish the timestamp contract in A/persistence/repository-parity-contract.ts and A/persistence/row-mapping.ts. Preserve real microseconds and verify equivalent instants across database time zones. Run `pnpm test:integration` on disposable UTC and non-UTC databases before changing queue storage.

- [x] Add stable item identity, queue revision and attempt history to D/backlog.ts, D/persistence.ts and A/persistence/schema.ts. Generate an additive migration under drizzle/. Backfill existing run links. Verify `pnpm db:generate && pnpm db:check`.
- [x] Implement atomic pending-item edits, reorder and claim in both persistence adapters. Reject stale edits or an edit racing dispatch. Bind idempotency to task and attempt rather than mutable ordinal. Test rollback and concurrent claims in A/persistence/postgres.integration.test.ts with `pnpm test:integration` against a disposable TEST_DATABASE_URL. A skipped suite cannot close this step.
- [x] Update C/application/control-plane-service.ts and D/backlog.ts so failed tasks can retry from the last verified base, be explicitly skipped or remain paused. Keep old attempts visible and reject stale bases. Pending cancellation must be durable. Verify `pnpm --filter @agentos/core test src/backlog.test.ts` and `pnpm --filter @agentos/control-plane test src/application/control-plane-service.test.ts`.
- [x] Add apps/control-plane/app/api/backlogs/[id]/items/route.ts, update C/ui/backlog-forms.tsx and the project page. Expose edit, reorder, retry, skip, pause and clear reasons. Add tests/e2e/backlog.spec.ts and run `pnpm exec playwright test tests/e2e/backlog.spec.ts`.

## 3. Integrate one coding worker

- [x] Define an implementation request and result in D/ports.ts. Include approved inputs, isolated checkout, deadline, cancellation, changed files and evidence. Add A/codex/client.ts and client.test.ts for official client readiness, missing login, quota limits, malformed output, timeouts and cancellation. Use recorded synthetic events. Verify `pnpm --filter @agentos/adapters test src/codex`.
- [x] Add A/codex/worker.ts and worker.test.ts. Run the client against a disposable checkout of the pinned revision with restricted access and no publisher credentials. Collect a bounded diff, reject protected paths and clean up on every exit. Run `pnpm --filter @agentos/adapters test src/codex/worker.test.ts`.
- [x] Connect the worker at the implementation boundary in A/local-direct/composition.ts and A/trigger/production-handler.ts. Keep trusted verification and publication external to the agent. Add a fixture for a lying worker, a restart after publication and a provider outage. Run `pnpm --filter @agentos/adapters test src/local-direct src/trigger`. With authorization, repeat on a throwaway local repository using the installed signed-in client. Record actual quota behavior.

### 2026-12-21 queue and worker verification

Migration `0027_backlog_recovery` backfills attempts, adds the queue revision and defers the ordinal uniqueness check to statement completion for swaps. Both repositories run the same race and rollback contract. PostgreSQL 16 passed all 41 persistence cases in UTC and again in America/Sao_Paulo. Schema generation found no drift and `pnpm db:check` passed. The two separate Neon HTTP publication cases still need their own environment.

A claim records the task as running before dispatch. Reconciliation can reclaim a stranded dispatch after 30 seconds using the same task and attempt key. The browser suite exercises edit, reorder, confirmed skip, mobile layout and retry with a link back to the failed run. The two existing scaffold assertions now check the operator's converted time and expand the approval details before checking its scope hash.

The local-direct, Codex and feature workflow suites passed 299 cases. They include false evidence, process cleanup, provider outage, replay after publication, and a failed Codex review. The approved [synthetic trial](../../architecture/codex-subscription.md) used the implementation role only. The first attempt failed with a generic error. The first diagnostic retry identified the macOS executable symlink problem. The second returned the requested file change and test evidence with 48,424 input and 207 output tokens. No account balance or remaining quota was available. No live project, publication or API-key fallback was used.

The uncached workspace run passed all 14 lint, typecheck, build and test tasks with 1,533 passing tests. Of the 43 environment-dependent skips, 41 passed on the disposable PostgreSQL databases above. All 13 Playwright tests passed. On the port 3271 memory preview the subscription option was enabled by the existing CLI login, and the project default remained selected after reloading. The seeded CSV task remains paused for manual review.

## 4. Start and supervise work without YAML

- [x] Update C/application/setup-readiness.ts, C/ui/setup-wizard.tsx and C/application/control-plane-service.ts. Discover repository instructions, stack, revision, candidate checks and baseline status. Ask before running repository commands. Confirm permitted workspace, agent, budget and test command separately from inspection. Add a minimal new-project path. Test `pnpm --filter @agentos/control-plane test src/application src/ui`.
- [x] Add D/delegation.ts and tests for a versioned grant bound to project, revision or verified chain, task list, criteria, paths, provider, spend ceiling and expiry. Recheck on dispatch and resume in C/application/control-plane-service.ts and at the approval gate in A/trigger/workflow.ts. Reject changed scope and fall back to explicit review. Verify `pnpm --filter @agentos/core test src/delegation.test.ts` and `pnpm --filter @agentos/adapters test src/trigger`.
- [x] Update C/ui/start-run-form.tsx, C/ui/setup-wizard.tsx and the project page. Hide unsupported new goal starts, retain history, show next action, test result, branch and review instructions. Cover permission changes and missing login in tests/e2e/delegation.spec.ts. Run `pnpm exec playwright test tests/e2e/delegation.spec.ts`.

## 5. Demonstrate delivery and decide whether to advance

- [x] Add scripts/phase-one-trial.mjs and versioned local fixtures. Create three disposable Git repositories with two tasks each. Hold A, complete B and C, restart during a wait, recover, reject one failed check and retry. Verify branch contents, unchanged original checkouts, attempt history and absence of duplicate publication with `node scripts/phase-one-trial.mjs --fixture`.
- [x] Run `pnpm lint && pnpm typecheck && pnpm test`, the integration suite and browser tests. Repeat the trial with permission on real repositories and a signed-in worker. Write docs/codex/phase-one-trial.md with observed results, unresolved issues and links to local evidence. Review against every acceptance row before advancing.

## Local verification

From the worktree use `CI=true pnpm install --frozen-lockfile`, then `pnpm turbo run build --filter=@agentos/core --filter=@agentos/adapters`. Copy the ignored type stub with `cp ../../apps/control-plane/next-env.d.ts apps/control-plane/` if present. Run the memory-only smoke server with the following command. It cannot dispatch paid work or demonstrate durable recovery.

```sh
cd apps/control-plane
AGENTOS_PUBLIC_URL=http://localhost:3271 AGENTOS_REPOSITORY=memory \
  AGENTOS_CODEX_BIN="$(command -v codex || true)" \
  AGENTOS_SESSION_SECRET="$(openssl rand -hex 32)" AGENTOS_E2E_SEED=enabled \
  ./node_modules/.bin/next dev --hostname localhost --port 3271
```

The named launch configuration now uses `npm run dev` with a local workspace root and a node test allowlist. It also enables the Codex login probe when available. For the recovery example sign in through `/auth/local`, then send an authenticated `POST /api/test/seed?recovery=1` from that origin. Open `/projects/e2e-project` and `/configuration`. The preview probes the CLI login only if installed and leaves the model selection unchanged.

Review the local result before shipping. To reduce parallelism set AGENTOS_LOCAL_CONCURRENCY=1 and restart. Approval waits still release capacity. To roll back scheduling entirely, drain active work and revert the scheduling change. No scheduler migration is needed.
