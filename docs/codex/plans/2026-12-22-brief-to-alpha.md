# Phase 3 · Brief to alpha implementation plan

> **For agentic workers:** Use superpowers:executing-plans for inline implementation. Use superpowers:subagent-driven-development only if the owner chooses delegation. Track progress with the checkboxes below.

**Follow-up decision · 2026-12-22.** Tasks 2–10 use the shared persistence contract for the two database implementations and the durable browser trial for approval, restart and review cases. The memory-backed browser suite checks drafts, conflicts and the isolated verifier. Planning and source checks live beside `alpha-plans.ts` in `alpha-planning.ts` and `alpha-source.ts`. The existing feature workflow already invokes `delegatedTask` before worker sessions, resume and publication, so task 6 extends that common gate without another Trigger workflow. The proposal ID resolves the immutable check set. The grant carries the predecessor and task limits. The existing review renderer supplies both viewport images. Inbox links directly to the project decision. The live result and the reasons for its two corrections are in the [trial record](../phase-three-trial.md).

**Goal** — Take a short product brief through one bounded scope approval to a locally verified alpha. Repeat with a feature request against an existing repository.

**Architecture** — Add a versioned proposal before the ordinary backlog and a final verification step after it. Keep one active proposal or delivery per project in this first release. Preserve manual queues, feature runs, the existing local dispatcher, independent verification and operator control of merges.

**Tech stack** — TypeScript, Zod, Next.js, PostgreSQL 16, Drizzle, local Git, Codex CLI transport, Vitest and Playwright. Use the [approved spec](../specs/2026-12-22-brief-to-alpha.md) for acceptance. Line numbers refer to `967f1ed`.

---

## Delivery sequence

| Slice                     | What the owner can do                                                   | Exit gate                                                                                                       |
| ------------------------- | ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| 3A · Propose, tasks 1–4   | Enter a brief, answer a question, edit the proposed scope and reopen it | A valid proposal survives restart. No delivery exists.                                                          |
| 3B · Authorize, tasks 5–7 | Approve one bounded plan and watch the ordered work start               | Double submission and restart create only one queue. No extra task approval on the happy path.                  |
| 3C · Verify, tasks 8–10   | Resolve a scope change, test the new app and review evidence            | The invoice demo passes on a clean final checkout. A deliberately incorrect total fails.                        |
| 3D · Extend, tasks 11–12  | Add a feature to an existing project while preserving prior behavior    | Both demos pass from Home, including baseline regression checks. Record live and synthetic evidence separately. |

Deliver 3A first. Keep execution unavailable until 3B enforces authority. Keep alpha readiness unavailable until 3C verifies all outcomes. Avoid enabling an unfinished path for real projects. A live product claim also requires the separate authorized evaluation in task 12.

## File map

Paths below use `CP` for `apps/control-plane`, `A` for `packages/adapters` and `C` for `packages/core`. New files are named in their tasks.

| Existing file and lines                                                                                                                                                 | Responsibility                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `C/src/index.ts:1-21`, `C/src/persistence.ts:518-534,631-637,741-751`                                                                                                   | Domain exports, project document reads, pending work and backlog commits                   |
| `C/src/backlog.ts:81-138`, `C/src/delegation.ts:30-212`                                                                                                                 | Preserve existing progression and validation. Add an explicit grant version for plans.     |
| `A/src/persistence/schema.ts:185-195`, `A/src/persistence/in-memory.ts:267-299,1015-1050,1899-1955`, `A/src/persistence/neon-repository.ts:438-477,1315-1355,2250-2314` | Reuse project documents and optimistic updates. Add a scoped lookup for current decisions. |
| `A/src/codex/client.ts:189-292`, `A/src/codex/worker.ts:29-49,163-248`                                                                                                  | Read-only structured transport. Keep the existing feature plan role separate.              |
| `A/src/trigger/workflow.ts:544-558,624-630,2375-2470,2672-2732,2829-2875`                                                                                               | Check delegation before sessions, validate candidate changes and verify before publication |
| `CP/src/application/control-plane-service.ts:2354-2573,2574-2651,2713-2752,2790-2970,3069-3125,3433-3638`                                                               | Source chain, grant, queue creation, Resume, dispatch and actionable decisions             |
| `CP/src/application/supervision.ts:16-108`, `CP/app/api/supervision/route.ts:1-75`                                                                                      | Project memory, feedback and authenticated route conventions                               |
| `CP/src/application/workflow-reconciliation-runtime.ts:6-33`, `CP/src/application/workflow-reconciliation.ts:604-625`                                                   | Resume interrupted transitions through the existing project sweep                          |
| `CP/app/projects/[id]/page.tsx:51-120`, `CP/app/page.tsx:17-150`, `CP/app/inbox/page.tsx:1-66`, `CP/src/ui/inbox-view.tsx:1-100`, `CP/src/ui/rail-status-model.ts:8-16` | Brief editor, task and journey status, decision links and review                           |
| `CP/src/application/local-baseline.ts:116-141`, `A/src/local-git/source-snapshot.ts:106-256`                                                                            | Isolated baseline and source ingestion at an authorized commit                             |
| `A/scripts/trial.config.mjs:1-1`, `A/scripts/trial-cli.mjs:1-77`                                                                                                        | Explicit Vitest discovery and mock transport                                               |
| `CP/src/local-system/review.ts:19-101,102-180`, `scripts/capture-preview.mjs:1-70`                                                                                      | Revision-bound captures, offline page isolation and interaction limits                     |
| `scripts/phase-one-trial.mjs:1-74`, `A/scripts/phase-one.test.mjs:340-520`, `A/scripts/supervision.mjs:20-277`                                                          | Reference harness for temporary Git, PostgreSQL and browser checks                         |
| `package.json:10-25`, `.claude/launch.json:1-20`, `.github/workflows/ci.yml:49-75`                                                                                      | Trial entry point, port registry and CI                                                    |

**Do not modify** generated wiki pages, installed skills, historical SQL migrations, existing goal workflow semantics, unrelated provider credentials, production deployment settings, the default chain-depth policy or the owner's repositories. Keep the old delegation format readable. Before any change under `A/src/trigger` load the repo's `trigger-authoring-chat-agent` skill. Read [project sources](../../architecture/project-sources.md) before touching import or inspection.

## Development setup and verification

Run commands from the approved worktree. Use an isolated test database. The synthetic trial supplies its own database and dummy worker clients. Do not copy live keys into fixtures.

```sh
CI=true pnpm install --frozen-lockfile
pnpm turbo run build --filter=@agentos/adapters
pnpm --filter @agentos/control-plane exec next typegen
pnpm exec playwright install chromium
```

Rebuild dependencies after changes to core or adapters because the app imports compiled packages. For every task run the named failing case first, then the passing command, review the diff and commit only its files. Set `TEST_DATABASE_URL` to a disposable PostgreSQL 16 database before the integration gate. The test examples below specify the contracts to introduce. The tasks are pending until the checks pass. All examples use a configured test project and synthetic credentials. For an unsupported scope, show what cannot run and why before any owner authorization.

## 3A · Brief to reviewable proposal

### 1. Validate a proposal before it reaches a queue

- [x] Create `C/src/alpha-plan.test.ts`. Run `pnpm --filter @agentos/core exec vitest run src/alpha-plan.test.ts`. Start with missing exports and then assert the invalid plans below are rejected.
- [x] Create `C/src/alpha-plan.ts` and export it in `C/src/index.ts`. Use strict Zod objects, bounded strings and arrays. A proposal has `version: 'alpha-v1'`, summary, assumptions, exclusions, journeys, milestones and tasks. Each journey has an ID, observable outcome, sample data and typed steps or a manual procedure. Each milestone lists journey IDs. Each task has a stable ID, milestone ID, journey IDs, title, description, exact allowed path, required text and prerequisite task IDs.
- [x] Implement the order check below. Require unique IDs within each collection, nonempty scope, coverage of all journeys, no orphan milestones, no foreign references and at least one approved check per journey. A task can depend only on earlier tasks. Reject excess tasks against the available stack depth before displaying approval. Never truncate.
- [x] Rerun the core command. Include duplicate IDs, a cycle, unsupported actions, a protected acceptance path, an uncovered payment journey and a fourth task with three available slots. Commit `feat: validate bounded alpha proposals and journey coverage`.

```ts
export function orderedTasks(
  tasks: readonly { id: string; after: readonly string[] }[],
  available: number,
): boolean {
  const seen = new Set<string>();
  if (!tasks.length || tasks.length > available) return false;
  for (const task of tasks) {
    if (seen.has(task.id) || task.after.some((id) => !seen.has(id)))
      return false;
    seen.add(task.id);
  }
  return true;
}

// In alpha-plan.test.ts
expect(orderedTasks([{ id: 'total', after: ['create'] }], 3)).toBe(false);
expect(
  orderedTasks(
    [
      { id: 'create', after: [] },
      { id: 'total', after: ['create'] },
    ],
    3,
  ),
).toBe(true);
```

### 2. Save drafts, answers and revisions

- [x] Create `CP/src/application/alpha-plans.test.ts`. Run `pnpm --filter @agentos/control-plane exec vitest run src/application/alpha-plans.test.ts`. Race two saves with the same expected revision. Verify one succeeds and a stale tab receives HTTP 409 with the current revision.
- [x] Create `CP/src/application/alpha-plans.ts`. Use `getProjectDocument` and `saveProjectDocument`. Store an immutable revision under a unique key before switching the current pointer with compare-and-set. Follow reachable pointers only. Keep the last accepted scope separate from a proposed replacement. Retain abandoned revisions for audit without making them runnable.
- [x] Add parity cases in `A/src/persistence/in-memory.test.ts` and `A/src/persistence/postgres.integration.test.ts`. Reload after a failed pointer update. Prove a stale reply cannot replace the winning revision, and projects with the same brief never share records.
- [x] Rerun the service test, `pnpm --filter @agentos/adapters exec vitest run src/persistence/in-memory.test.ts` and `pnpm test:integration` with disposable `TEST_DATABASE_URL`. Commit `feat: persist versioned alpha drafts and decisions`.

```ts
const currentKey = 'alpha:current';
const revisionKey = (id: string) => 'alpha:revision:' + id;
const queueKey = (id: string) => 'alpha:queue:' + id;
const evidenceKey = (id: string, sha: string) =>
  'alpha:evidence:' + id + ':' + sha;
```

The current record includes lifecycle state, draft or proposal ID, accepted revision ID if present, previous revision, pending decision, request ID and queue ID when assigned. Store source SHA, config and memory revision, provider, planning allowance and answers in the immutable input snapshot. Use a server-issued request ID and compare payloads on replay. An exact duplicate returns the previous result. Reusing a key with different inputs conflicts.

### 3. Produce questions or a plan with read-only authority

- [x] Add `A/src/codex/alpha-planner.test.ts` and a synthetic response mode in `A/scripts/trial-cli.mjs`. Run `pnpm --filter @agentos/adapters exec vitest run src/codex/alpha-planner.test.ts`. The client must reject invalid JSON, a missing login, arbitrary command fields, quota exhaustion and an answer for a previous draft.
- [x] Create `A/src/codex/alpha-planner.ts` and export the adapter via `A/src/index.ts`. Use `invokeCodex` in a private temporary directory with only the authorized context. Use a separate `alpha-proposal-v1` request. Accept a strict questions, proposal or blocked response. Never pass a repository path, provider key or publication credential in the brief. Remove the temporary directory on all exits.
- [x] In `CP/src/application/alpha-plans.ts` reserve one call for the selected draft before starting it. A question includes the decision, suggested answer and impact. Save answers with the brief. A further generation displays its allowance first. On uncertain interruption mark the call unresolved and require an explicit retry. Never spend again on reload. Show unsupported workers and unknown quota honestly.
- [x] Rerun both adapter and service tests. Assert saving a draft calls the planner zero times, repeated generation with the same key once, and quota failure never calls an API client. Commit `feat: propose alpha scope through a read-only planner`.

```ts
// Inside the adapter, using the existing CodexInvocation interface.
const request = {
  cwd,
  signal,
  timeoutMs,
  prompt,
  schema,
  writable: false,
} satisfies CodexInvocation;
const result = await invokeCodex(bin, request);
// Validate result.data against the strict reply schema before saving result.usage.
```

### 4. Review and refine from the project page

- [x] Add `tests/e2e/alpha.spec.ts` with a fresh project. Require a visible question, editable answer and draft recovery after reload. Run `pnpm exec playwright test tests/e2e/alpha.spec.ts --retries=0`.
- [x] Create `CP/app/api/alpha/route.ts` using `handleApi` and `requireSessionAuthentication`. Define strict actions for save, generate, answer and discard. Bind the authenticated project, expected revision and request ID. Resolve configuration on the server. Reject cross-project access and stale replies.
- [x] Create `CP/src/ui/alpha-plan.tsx` and mount on `CP/app/projects/[id]/page.tsx`. Show the proposal in journey order, assumptions, exclusions, editable feedback, expected examples and a collapsed technical scope. Display blocked reasons when the project is unconfigured. A text edit invalidates the old proposal. Keep approval disabled until task 7.
- [x] Add `listPendingAlphaDecisions` to `C/src/persistence.ts` and both persistence adapters using the current-record key, project filter and actionable states. Update `countInboxAttention` in `CP/src/ui/rail-status-model.ts` to include deduplicated plan decisions. Expose questions in `CP/src/application/control-plane-service.ts`, Home and Inbox, including counts and direct links. Validate the existing 50-newer-runs case and an answered question disappearing once.
- [x] Rerun the browser test and `pnpm test:integration`. Use synthetic data through the existing test harness. No new unauthenticated route. Commit `feat: review alpha proposals and answer material questions`.

```ts
await page.getByRole('button', { name: 'Start from a brief' }).click();
await page
  .getByLabel('Project brief')
  .fill('Track invoices and mark them paid.');
await page.getByRole('button', { name: 'Save draft' }).click();
await page.reload();
await expect(page.getByLabel('Project brief')).toHaveValue(
  'Track invoices and mark them paid.',
);
```

## 3B · One approval to ordinary delivery

### 5. Make approval replay-safe

- [x] Add cases to `CP/src/application/alpha-plans.test.ts` and `CP/src/application/control-plane-service.test.ts`. Interrupt after reservation, queue creation, each item, grant creation and activation. Run `pnpm --filter @agentos/control-plane exec vitest run src/application/alpha-plans.test.ts src/application/control-plane-service.test.ts`. Before recovery, verify no partial queue is dispatchable.
- [x] Add `CP/src/application/alpha-activation.ts`. Reload immutable scope, compare source, worker, budget, expiry and memory, then claim the exact revision with the current-record compare-and-set. Use the approved revision's server UUID to derive a reserved queue ID. Pass this internal binding into `createBacklog` in `CP/src/application/control-plane-service.ts`. Never accept it from ordinary backlog requests.
- [x] Save the queue binding first, write the paused backlog, then map its ordered item IDs to the approved tasks. Verify title, description, count, order and source on replay. Persist the complete grant, advance the approval record to authorized, then activate. Before claim and dispatch recheck the current record. Guard manual Resume, edit, skip, delete and grant replacement for the reserved namespace. Allow pause and withdrawal.
- [x] Wire recovery into `CP/src/application/workflow-reconciliation-runtime.ts` before the project backlog advances. If the record says authorized but activation was interrupted, confirm no intervening pause or withdrawal before replaying. Use a revision-checked queue commit to avoid undoing a pause. Missing or mismatched bindings block the queue even if someone clears the grant.
- [x] Rerun the service tests and add competing approvals to `A/src/persistence/postgres.integration.test.ts`. Run `pnpm test:integration`. Expect one approved revision, one queue, one grant and at most one run per item. Commit `feat: recover an approved alpha backlog without duplicate dispatch`.

```ts
const alphaBacklogId = (revisionId: string) => 'backlog_alpha_' + revisionId;
const isAlphaBacklog = (id: string) => id.startsWith('backlog_alpha_');

expect(isAlphaBacklog(alphaBacklogId('rev1'))).toBe(true);
expect(isAlphaBacklog('backlog_regular')).toBe(false);
```

### 6. Enforce the approved boundaries in the worker

- [x] In `C/src/delegation.test.ts` and `A/src/trigger/workflow.test.ts`, start with a valid legacy grant. Exercise a plan grant with stale memory, different model, changed task, extra file, wrong parent, expiry, revoked authority during verification and a second attempt. Run `pnpm --filter @agentos/core exec vitest run src/delegation.test.ts` and `pnpm --filter @agentos/adapters exec vitest run src/trigger/workflow.test.ts`.
- [x] Add a strict `alpha-delegation-v1` variant to `C/src/delegation.ts`. Extend the existing fields with proposal ID, total allowance, immutable check references and optional authorized predecessor for a revised plan. Keep the existing `delegation-v1` path unchanged. Resolve the variant by its version in the project view and dispatch. For reserved queues reject the legacy variant.
- [x] In `CP/src/application/control-plane-service.ts` and `C/src/delegation.ts` enforce the entire worst-case task allowance at approval. Require one attempt per task and pin the worker. Limit the initial planner to the approved Codex subscription. Keep subscription calls, reported usage, estimated limits and actual metered spend distinct. Reuse the workflow's own budget admission. Reject a material change to the policy.
- [x] In `A/src/trigger/workflow.ts` revalidate the grant at the existing session, resume and publication gates. Keep `validChanges`, protected acceptance files, trusted command verification, exact parent and prior attempts. Preserve the original required-text check as a narrow scope constraint. A completion still needs journey evidence in task 8.
- [x] Rerun core and workflow tests plus `pnpm --filter @agentos/adapters exec vitest run src/trigger/workflow-budget.test.ts`. Confirm a revoked run cannot publish. Commit `feat: enforce approved alpha authority across feature runs`.

```ts
export function withinAllowance(count: number, perTask: number, total: number) {
  return (
    [count, perTask, total].every((n) => Number.isSafeInteger(n) && n > 0) &&
    count <= Math.floor(total / perTask)
  );
}

expect(withinAllowance(3, 5, 15)).toBe(true);
expect(withinAllowance(3, 5, 14)).toBe(false);
```

### 7. Expose approval and progress

- [x] In `tests/e2e/alpha.spec.ts` assert the owner sees the exact example outcomes, exclusions, repository, files, agent, billing, trusted command, expiry and task count. Open an older tab and edit the current proposal. Verify stale approval is refused. Run `pnpm exec playwright test tests/e2e/alpha.spec.ts --retries=0`.
- [x] Add approve, pause and withdraw actions in `CP/app/api/alpha/route.ts`. Render `Approve and start`, pause, withdrawal and a link to the ordinary backlog in `CP/src/ui/alpha-plan.tsx`. Disable controls before hydration and during submission. Derive progress from evidence and display unverified outcomes separately.
- [x] Mount a shared summary in `CP/app/page.tsx` and `CP/app/projects/[id]/page.tsx`. Keep milestone ordering and links to the pinned commits. Queue completion displays `Awaiting verification` until task 8 supplies a result. A stale proposal leads back to review.
- [x] Run `pnpm test:e2e` plus the activation tests from task 5. Both an expired grant and an interrupted activation must be recoverable without an unintended new attempt. Commit `feat: approve bounded alpha work and follow progress on Home`.

```ts
const approve = page.getByRole('button', { name: 'Approve and start' });
await expect(approve).toBeEnabled();
await approve.click();
await expect(page.getByRole('link', { name: 'View backlog' })).toBeVisible();
await expect(page.getByText('Ready for review', { exact: true })).toHaveCount(
  0,
);
```

## 3C · Independent evidence and the new app

### 8. Verify outcomes against the final delivery

- [x] Add `C/src/alpha-evidence.test.ts` and `A/src/local-git/alpha-checkout.test.ts`. Seed one early successful commit and a final regression. Run `pnpm --filter @agentos/core exec vitest run src/alpha-evidence.test.ts` and `pnpm --filter @agentos/adapters exec vitest run src/local-git/alpha-checkout.test.ts`. Earlier evidence must never satisfy a later revision.
- [x] Create `A/src/local-git/alpha-checkout.ts`. Resolve the recorded project and exact successful publication, verify ancestry, and materialize a fresh isolated checkout with no inherited hooks, credentials or shared working files. Return the validated snapshot to the control plane. Invoke `runLocalBaseline` in `CP/src/application/local-baseline.ts` from the application layer to avoid an adapter dependency on Next.js. Use the same snapshot for the browser. Fail on missing objects, symlinks escaping the root, dirty starting state or a mismatched SHA. Remove scratch files on all exits.
- [x] Create `scripts/verify-alpha.mjs` with the same sandbox, offline context, iframe policy, request blocking and deadlines as `scripts/capture-preview.mjs`. Share the isolation code through `scripts/preview-context.mjs`. Use bounded fill-by-label, activate-by-role and exact value assertions. Reject script text as an operation, untrusted selectors, URLs, duplicate matches and unknown actions. Use a clean browser context per journey and explicit setup steps for prerequisites. Collect observed values and desktop/mobile images.
- [x] Create `C/src/alpha-evidence.ts` and `CP/src/application/alpha-verification.ts`. Use the project sweep to claim verification after successful work. Limit concurrency and time, isolate failures per project, and recover expired claims. Rerun every required journey at the final commit. Store immutable attempt evidence with plan, SHA, check ID, expected, observed, source and time. Publish a result only if the plan and final head still match. Keep the last successful comparison available. Add automated interaction cases in `tests/e2e/alpha.spec.ts` using exact visible outputs. The final trial must exercise these steps against the actual Git publication.
- [x] Rerun both suites and `pnpm test:supervision`. Run `pnpm exec playwright test tests/e2e/alpha.spec.ts --retries=0`. Include a page with “30.00” in hidden markup but 25.00 in the visible total. An exact assertion on the visible named output must fail. Commit `feat: verify every alpha journey on a clean final checkout`.

```ts
type Evidence = {
  revisionId: string;
  sha: string;
  checkId: string;
  passed: boolean;
};

// Call with the latest trusted result for each approved check, including baseline.
export function allPassed(
  revisionId: string,
  sha: string,
  required: readonly string[],
  latest: ReadonlyMap<string, Evidence>,
) {
  return (
    required.length > 0 &&
    required.every((id) => {
      const result = latest.get(id);
      return (
        result?.checkId === id &&
        result.revisionId === revisionId &&
        result.sha === sha &&
        result.passed
      );
    })
  );
}

expect(
  allPassed(
    'r2',
    'new',
    ['total'],
    new Map([
      [
        'total',
        { revisionId: 'r2', sha: 'old', checkId: 'total', passed: true },
      ],
    ]),
  ),
).toBe(false);
```

### 9. Handle scope changes and owner review

- [x] In `CP/src/application/alpha-plans.test.ts` simulate a requested change after one published task. Run `pnpm --filter @agentos/control-plane exec vitest run src/application/alpha-plans.test.ts`. Reject automatic expansion, a stale decision, a replaced parent and attempts to bypass a failed required journey.
- [x] Add `CP/src/application/alpha-revisions.ts`. Pause the plan and revoke further use of the old grant. Preserve the approved snapshot and verified prefix. Store the proposed replacement, old/new journeys, checks, budget, files, reason and last verified parent. On acceptance create a new immutable revision and a queue for remaining work only. Extend the plan grant's first-task check in `C/src/delegation.ts` to validate the explicitly pinned parent using `resolveChain` in the service. Refuse unverified ancestry or excess depth. Declining keeps work paused with an option to revise. Do not reissue a grant on reload.
- [x] Add request-change, accept-change, decline-change, record-test and accept-alpha actions to `CP/app/api/alpha/route.ts`. Add `CP/src/ui/alpha-review.tsx` to Home, project and Inbox views. Show the precise effect of a decision, known defects, local run instructions and expected inputs. Keep a required failed check open. A manual observation is valid only for a designated manual step at that SHA. Acceptance has no merge or deployment action.
- [x] Rerun service tests and `pnpm exec playwright test tests/e2e/alpha.spec.ts --retries=0`. Confirm a second project's work continues through the wait, and operator feedback supersedes readiness for the changed scope. Commit `feat: review scope changes and accept a verified alpha`.

```ts
await expect(page.getByText('Needs your test', { exact: true })).toBeVisible();
await expect(page.getByRole('button', { name: 'Accept alpha' })).toBeDisabled();
await page.getByRole('button', { name: 'Record passing test' }).click();
await expect(page.getByText('Ready for review', { exact: true })).toBeVisible();
```

### 10. Deliver the invoice tracker from a brief

- [x] Create `A/scripts/alpha.test.mjs` and `A/scripts/alpha-browser.mjs`. Add `--alpha` to `scripts/phase-one-trial.mjs` using its private socket, cleanup and synthetic-only mode. Include `scripts/alpha.test.mjs` in `A/scripts/trial.config.mjs` and select that exact file only for `--alpha`. Register `test:alpha` as `node scripts/phase-one-trial.mjs --alpha` in `package.json` and `phase-3-alpha-trial` on port 3293 in `.claude/launch.json`. Run `pnpm test:alpha`. First assert an incomplete delivery stays open.
- [x] Seed only the project's initial test harness and the [invoice brief](../specs/2026-12-22-brief-to-alpha.md#1-new-app). Extend `A/scripts/trial-cli.mjs` to respond to the read-only planning request and normal worker requests. Supply no backlog or finished plan directly to the application database. Record which inputs each fixture saw. Ensure the implementation worker receives the approved requirements and predecessor.
- [x] Drive generation, the tax answer, review, one approval, delivery, evidence and owner acceptance through the browser. Restart between tasks. Verify that a pending question remains visible after 50 newer runs, a second project continues and no extra permission appears on the happy path. Assert the count of scope approvals from durable records.
- [x] Run `pnpm test:alpha` again with the incorrect-total case and an earlier-journey regression in the final commit. Require both to stay open. The valid case must pass all approved steps at the final SHA. Commit `test: deliver and verify an invoice tracker from a brief`.

```json
{
  "client": "Sample Studio",
  "items": [
    { "quantity": 2, "price": "12.50" },
    { "quantity": 1, "price": "5.00" }
  ],
  "expectedOutstanding": "30.00",
  "afterPayment": { "status": "Paid", "outstanding": "0.00" }
}
```

## 3D · Existing application and release evidence

### 11. Extend an existing project without losing behavior

- [x] Add `A/scripts/alpha-existing.mjs` with a separate disposable repository, committed task-list page, original regression tests and an unrelated file. Register a second scenario in `A/scripts/alpha.test.mjs`. Run `pnpm test:alpha`. Assert inspection-only import enables no planning call or work, then explicitly configure the project.
- [x] In `CP/src/application/alpha-plans.ts` check that the existing committed baseline passed and still matches before generation and approval. Provide a permitted, size-bounded snapshot and existing test summary to `A/src/codex/alpha-planner.ts`. Verify the first delivery uses that source. If it moved, require a refreshed proposal. Keep setup and import permissions independent.
- [x] In `A/scripts/alpha-browser.mjs` submit only the unfinished-filter brief. Approve once. Run the original tests and new behavior on the final checkout. Keep both tasks after toggling the filter. Compare the unrelated file and original tests to the starting commit. Cover a broken original test and a moved starting branch.
- [x] Run `pnpm test:alpha` and `pnpm test:e2e`. Require both the invoice and task-list scenarios to pass, with every negative scenario blocked for the specified reason. Commit `test: prove brief-driven feature delivery against an existing baseline`.

```json
{
  "start": [
    { "title": "Send estimate", "done": false },
    { "title": "Book room", "done": true }
  ],
  "unfinished": ["Send estimate"],
  "afterCompletingVisibleItem": [],
  "all": ["Send estimate", "Book room"]
}
```

### 12. Publish reproducible evidence and measure planning quality

- [x] Add `pnpm test:alpha` to the quality job in `.github/workflows/ci.yml` after sandbox preparation and the existing trials. Only synthetic credentials and disposable local repositories are permitted there. Never set the live flag in CI.
- [x] Create `docs/codex/phase-three-trial.md` with commit, environment, brief, proposed and accepted scope, owner corrections, planned versus actual attempts, interruptions, first review time, results by final SHA, evidence links and limitations. Keep the brief-to-plan quality evaluation distinct from fixture orchestration. Update `README.md` and `docs/roadmap.md` only for demonstrated behavior.
- [x] Run the full local commands below. Smoke-test the affected project, Home and Inbox through the browser. Review screenshots and failure reasons. Keep the trial reproducible using seeded data only. Commit `docs: record Phase 3 evidence and supported limits` and verify both hosted jobs after authorized publication. Local checks passed on 22 December 2026. Hosted checks depend on publication approval.
- [x] For a live evaluation obtain specific permission for the repositories, planning inputs, provider and maximum calls first. Use unseen variations of both briefs, with no prewritten task list. Compare each proposal against the stated goals before granting any implementation. Record omissions, invented requirements, exclusions, owner edits, whether the app passed and actual usage. If there is no authorization, label live behavior unverified and retain the synthetic report.

```sh
pnpm format:check
pnpm turbo run build --filter=@agentos/adapters
pnpm --filter @agentos/control-plane exec next typegen
pnpm db:check
pnpm lint
pnpm typecheck
pnpm test
pnpm test:integration
pnpm test:e2e
node scripts/phase-one-trial.mjs --fixture
pnpm test:supervision
pnpm test:alpha
```

## Acceptance record

| Scenario                | Required observation                                                                             | Tasks |
| ----------------------- | ------------------------------------------------------------------------------------------------ | ----- |
| Brief and clarification | No owner-written tasks, no charge on save, one active question after restart                     | 1–4   |
| Approval and recovery   | One plan approval per happy path, one complete queue, no duplicate dispatch                      | 5–7   |
| Authority changes       | Expired or stale permissions stop work. A replacement preserves the verified parent.             | 6, 9  |
| Independent evaluation  | Earlier success, hidden text, worker testimony and failed baselines cannot mark a revision ready | 8–11  |
| Hands-on review         | Review shows the pinned app, sample steps, known gaps and any manual test outstanding            | 8–10  |
| Existing source         | Inspection alone grants no execution. Original tests still pass at delivery.                     | 11    |
| Reproducibility         | Both demos run on clean checkouts. Live claims cite separate authorized evidence.                | 10–12 |

Rollback by disabling new proposals and revoking outstanding plan grants. Leave read-only history and evidence available. Existing manual queues and supervised tasks must continue. Never downgrade a plan queue to an ordinary unbound queue.
