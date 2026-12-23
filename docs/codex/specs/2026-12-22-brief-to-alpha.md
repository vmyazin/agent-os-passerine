# Phase 3 · From brief to alpha

Status: Approved design

## Context

The [roadmap](../../roadmap.md) asks Passerine to deliver a small app from an outline. The owner chose a bounded plan with one scope approval. The first demonstration starts a new app. The second adds a feature to an existing repository.

[Phase 2](../phase-two-trial.md) proved that supervised work can be resumed, verified and compared across revisions. An operator still authors the tasks. Today's delegation permits a single file and required text per task, and the default stack allows three unmerged deliveries. A text match cannot prove that an invoice total is correct. The existing feature planner plans one change. The goal workflow repeats a command-based evaluation. Neither owns a product scope.

## Goals

- Let the owner supply an outcome, constraints and exclusions without writing tasks, file paths or tests.
- Make the proposed journeys, questions, work limits and evidence understandable before execution. Obtain one approval for the exact plan and authority.
- Use the existing backlog, feature runs, Git publication, Home and Inbox. Preserve the manual workflow.
- Verify the entire alpha at one final revision from a clean checkout. Distinguish a request to test, readiness for review and owner acceptance.

## The operator experience

1. **Describe.** In a new or existing configured local project, choose **Start from a brief**. Describe who needs what and what to leave out. Save and return later. Show which worker would see the brief, decisions and permitted repository context, plus billing mode and planning allowance. Generating a proposal requires permission for that call. Saving a draft makes no call. Existing [setup consent](../../architecture/local-setup.md) and [import boundaries](../../architecture/project-sources.md) still apply.
2. **Clarify.** Ask only about choices that change a required outcome, risk, cost or exclusion. State the consequence and a suggested answer. Record minor assumptions for review. For example, ask whether totals include tax if the brief leaves that open. A pending answer appears on Home and in Inbox, releases worker capacity and survives restart.
3. **Review.** Show a short proposal with journeys in the owner's words, examples of passing behavior, exclusions, assumptions, ordered milestones and dependencies. Make the generated tasks and checks inspectable. Show repository and starting commit, allowed files, worker, trusted command, task count, one attempt per task, expiry, spending limits and unknown subscription quota. The owner can request edits or discard the draft. No queue is runnable yet.
4. **Approve and start.** One action binds the reviewed revision to its permissions and starts its ordered backlog. Routine tasks inside the grant need no further owner action. Progress is measured in verified journeys, with the next milestone, pending decisions and evidence on Home. Distinguish interim progress from final verification.
5. **Handle exceptions.** A material discovery pauses affected work. Show the old and proposed scope, changed checks, cost and access, reason, work preserved and remaining tasks. Accepting the change authorizes only the reviewed replacement. Declining leaves the original record and completed work intact. A failed implementation alone cannot weaken a required check.
6. **Review the alpha.** Open the exact revision, instructions, sample inputs, screenshots, evidence for each journey and known gaps. A missing manual check shows **Needs your test** with steps and an expected result. Accept or request a revision from Home. Acceptance records the owner's decision and has no Git or deployment side effects.

## Scope and implementation boundary

### Plan and authority

- Put the versioned brief, proposal, journey checks and lifecycle rules in a new `packages/core/src/alpha-plan.ts`. Stable IDs connect outcomes to checks, milestones and tasks. Require unique IDs, valid references, acyclic dependencies, complete coverage and a deterministic execution order. Reject unsupported work visibly. Preserve the original brief and previous proposals.
- Use project-scoped persistence through `DomainRepository`. Save immutable proposal revisions and a current pointer with optimistic concurrency. Store approval, backlog binding and evidence against the exact revision. Distinguish stale edits, duplicate requests and interrupted work. Never let an older browser tab authorize a newer proposal.
- A separate read-only planning request in `packages/adapters` produces questions or structured proposals. Treat its output and repository content as untrusted. Select only known verification operations and existing trusted commands. Confine calls to approved inputs, worker and limits. Show unsupported providers before submission. Never switch billing modes implicitly.
- Compose the flow in `apps/control-plane/src/application/alpha-plans.ts` and authenticated routes. Reuse `ControlPlaneService.createBacklog`, reconciliation and `dispatchBacklogItem`. Materialize in a paused state with stable IDs. A retry after any partial write must converge on one complete queue. Reserve the plan-to-queue binding before making the queue visible. Guard every activation path, including ordinary Resume. Dispatch only after all bindings and the approval are durable and current.

### Delivery and evidence

- Keep one ordered backlog for each approved plan revision. Milestones group user outcomes within that queue. Start with small local, self-contained HTML deliveries that fit the configured stack and the existing one-file-per-task policy. Surface an oversized plan before approval and offer a narrower scope. Keep the default depth limit, protected tests, explicit merges and separate setup authority.
- Extend `packages/core/src/delegation.ts` with a versioned path for plan-bound grants. Preserve existing grants. Carry forward exact project, source, memory, configuration, worker, command, per-task limits, expiry and predecessor checks. Enforce the total allowance before spending. Require a fresh decision for changed scope, a retry beyond the grant or expanded access. On revocation stop new work and recheck before publication. Fail closed if the binding disappears.
- For a revised plan, retain the verified prefix. Explicitly bind remaining work to the last verified, authorized parent and recheck ancestry, configuration and depth. Never reuse the previous grant or silently restart from the default branch. If a safe continuation cannot be established, explain the required owner action.
- Run a trusted verifier independent of the authoring worker. Use approved declarative steps such as entering a field, activating a named button and comparing an exact displayed value. Reject executable expressions, arbitrary shell commands and external URLs. Reuse the isolation of `scripts/capture-preview.mjs`. Keep checks outside the worker's editable files. Record expected and observed values, revision and result.
- Recheck every required journey and baseline against a fresh checkout of the final published commit with documented sample data. Missing evidence, a wrong revision or a failed required check prevents **Ready for review** even when the queue is complete. A human-only check requires a recorded result against that same commit. A new delivery invalidates prior readiness. Keep old evidence available.
- Surface decisions through the existing actionable Inbox and Home projections independently of activity history. Show evidence and comparison links on Home. A stale screenshot, a task count or the worker's summary cannot satisfy a functional check.

## Demonstrations and acceptance

### 1. New app

> Build a small invoice tracker for a freelancer. I want to create an invoice for a client, see the total and mark it paid. Leave online payments and PDF export out.

For the trial, answer the tax question with “no tax” and confirm one currency and session-only data in the proposal. From the brief alone, propose ordered work and obtain one approval. On a clean checkout create an invoice for Sample Studio with two units at 12.50 and one at 5.00. Expect 30.00 outstanding. Mark it paid and expect zero outstanding with a paid status. Retest the creation journey on the final revision. Include a negative run with an incorrect total and the expected text present. It must fail.

### 2. Existing project

> Add a way to show only unfinished tasks in this local task list. Keep the original list and completion behavior.

Use a separately seeded, committed repository with passing regression tests. Show its baseline and pinned revision. With one open item and one completed item, filter to the open item, complete it, then return to all items and confirm both remain. Verify the original tests and new journey on the same clean checkout. Preserve unrelated files. An inspection-only import or changed baseline must block automatic execution.

### Release evidence

Run both flows from the browser with disposable repositories, local PostgreSQL and synthetic planner and worker clients in CI. Include a competing approval, interrupted activation, restart, scope change, rejected change, unrelated active project and final regression. Record interventions, time to first reviewable result, checked outcomes, gaps and usage when available. The happy path needs zero owner-authored tasks and one scope approval per project.

Synthetic trials establish orchestration behavior. Before claiming a real planner can decompose an unfamiliar brief, repeat with an authorized subscription and an unseen variation of each brief. Record the prompt, proposed coverage, owner corrections and final results separately. No live trial is authorized by this document.

## Non-goals

No new scheduler, parallel writers in a repository, specialized agent team, autonomous repair loop, general framework preview, automatic merge, deployment, provider expansion or implicit paid fallback. Preserve manual backlogs, supervised runs, existing goal history and unrelated tasks. [Phase 4](../../roadmap.md) covers broader team autonomy.
