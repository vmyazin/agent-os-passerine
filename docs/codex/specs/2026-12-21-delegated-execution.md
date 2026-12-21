# Phase 1 · Reliable delegated execution

Status: Approved design

## Context

The [roadmap](../../roadmap.md) starts with work the owner can describe today. The existing feature pipeline binds a request to a project revision, obtains approval, verifies changes and publishes a branch or draft PR. The local dispatcher ignores project identity for scheduling. The control plane can create a new dispatcher during reconciliation. An approval can occupy the queue for hours. A failed backlog item also needs a clear path back to work.

## Goals

1. Register a local repository or start an empty project. Check identity, branch, supported files, baseline tests, credentials and spending limits before starting paid work. Import alone grants inspection.
2. Let the owner create, edit and reorder pending tasks, set outcomes and pause or resume a project. Show each attempt and its next action. Keep running and completed work immutable.
3. Run one task at a time per project with bounded parallelism across projects. A human wait retains its place in that project and frees shared capacity. Reacquire capacity before continuing. Cancellation, failure and restart must leave later work recoverable.
4. Offer one official Codex integration using a local signed-in client. Require explicit execution authority and isolated source. Handle missing login, quota exhaustion, cancellation and unsupported capabilities without selecting a paid fallback.
5. Let the owner approve a finite list of tasks with fixed acceptance checks, repository scope, budget and expiry. Any material change requires renewed approval. Until that policy exists, preserve per-feature approvals.
6. Produce independently checked branches with test evidence and a short review guide. A failed check or missing evidence prevents publication.

## Scope and implementation boundary

- Scheduling lives in `createLocalDirectDispatcher`, the local approval waiter and `localDirectDispatchFromEnv`. One control-plane process owns a shared dispatcher. Use a configurable positive integer limit, initially two active projects. Preserve FIFO order within a project, reference deduplication, retry limits and database budget admission. Reconciliation must see the same execution records as the API.
- Task state lives in `packages/core/src/backlog.ts`, the persistence adapters and `ControlPlaneService`. Keep the existing feature run as the execution record. Store ordered tasks independently of attempts.
- The Codex worker belongs in `packages/adapters/src/codex/`. It may propose changes only. Trusted code validates allowed paths, runs the checks and publishes the result. Own execution permissions separately from project import. Keep secrets, publication credentials and other repositories outside agent access.
- The owner workflow belongs on the existing project, setup, inbox and run pages. Reuse the API and CLI contracts. Keep low-level logs available for diagnosis.

## Non-goals

No automatic project decomposition, concurrent writers in one project, distributed scheduling, multi-user tenancy, provider marketplace, production deployment, automatic merge, blanket approval, or new screenshot feed in this phase. Preserve historical goal data. An unsupported goal pipeline cannot stand in for planning.

## Acceptance

Run the following in deterministic local tests first, then on authorized repositories with a real worker. Record the revision, agent version, timestamps, checks, costs when available, blockers and owner actions.

| Scenario                                                              | Required observation                                                                                                       |
| --------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| A1 waits, A2 queued, B1 and C1 ready                                  | B and C can run together at limit two. A2 stays queued. A1 reacquires a slot after approval.                               |
| Cancel, duplicate delivery, transient error                           | No duplicate active attempt. Queued cancellations do no work. One transient retry at most. Other projects advance.         |
| Restart during work and during approval                               | Recover from durable records. Preserve decisions and evidence. Recheck uncertain side effects before retrying.             |
| Missing login, disallowed path, failed check or expired authorization | Visible blocker with a safe next action. No paid fallback, publication or widened permissions.                             |
| Three projects, at least two tasks each                               | Two finish independently while one waits. Resolve the blocker, finish the third and reproduce each result from its branch. |

A passing scheduler test proves only scheduling. Phase 1 stays open until the full demonstration passes.
