# Phase 3 trial · From brief to alpha

On 22 December 2026 the invoice tracker and the task-list extension each reached owner acceptance with one initial scope approval and zero owner-authored tasks. Both used a synthetic planner and worker. In a separate subscription evaluation the task-list variation passed on its first delivery. The quote calculator needed one reviewed correction.

## Reproduce the browser trial

Use Node.js 24, pnpm 11.12.0, Git, PostgreSQL 16 and sandboxed Chromium. Run as a regular user with `initdb` and `pg_ctl` on the PATH. The recorded local run used macOS, Node.js 24.18.0 and PostgreSQL 16.16.

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm test:alpha
```

The [trial](../../packages/adapters/scripts/alpha-browser.mjs) runs a local server on port 3293, a private PostgreSQL socket and disposable Git repositories. It drives Setup, project pages, Inbox and Home. The synthetic CLI answers the actual requests. The browser invokes reconciliation at specific checkpoints so the local timer cannot race a restart. CI runs this path after the [Phase 2 trial](phase-two-trial.md). No subscription credentials are needed.

The following run used `3116fc5`. Times run from entering the brief until the first result available for review, including the test interruptions. Object IDs belong to temporary repositories and change on each run. The console prints the commits, approval counts, attempts and timings. The server and repositories are removed on exit. Open `.turbo/alpha/proposal.png`, `.turbo/alpha/checks.png` and `.turbo/alpha/existing.png` for the proposal, mobile test and feature review.

| Brief and owner input                                                                                                                                                               | Planned / actual work                                                                                                     | Final commit and result                                                                                                                                                             |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Create invoices for a client, calculate totals and mark them paid. Exclude PDF export and online payments. Answer the tax question with no tax, one currency and session-only data. | Two planning requests, two tasks, one attempt each. Review after 10.98 s.                                                 | `2890fcfc9d09fef488da84b18a1934ff9a021256` passed the clean baseline and both automated journeys. A separate simulated mobile observation unblocked acceptance.                     |
| Add a way to show only unfinished tasks in this local task list. Keep the original list and completion behavior.                                                                    | One planning request and one implementation attempt. Review after 7.01 s, including the baseline and branch checks below. | `6a866c45a8da837838ed35117fd4d9086d665f18` passed the original tests, unfinished filter, completion, empty state and return to both items. Original tests and notes were unchanged. |

The invoice trial checked Sample Studio with two units at 12.50 and one at 5.00. It observed 30.00 outstanding, then Paid and 0.00 outstanding. Both journeys started with fresh pages on the final commit. A separate wrong-total delivery at `2bb2d9870dd7e66b36cbf146fee133dd4d1bfd4d` passed the baseline and contained hidden text saying 30.00. The visible 25.00 failed the earlier journey and prevented acceptance.

### Recovery and intervention

- The tax question survived a server restart and remained actionable after 50 newer runs. A stale approval returned HTTP 409. Another restart between the two deliveries preserved the queue. The [service tests](../../apps/control-plane/src/application/alpha-plans.test.ts) inject interrupted binding, queue, item, grant and activation writes. Both persistence implementations exercise competing pointer writes.
- After invoice acceptance the operator declined one heading change, then approved a new one. The replacement `c3649820126f1c1a7a64a7d82c35ccfff01ad81a` built on the accepted invoice commit. Its pending manual check left capacity for the existing project.
- Inspection allowed a draft only. A broken committed test blocked configuration. Moving the starting branch prevented approval. Moving the delivery branch revoked readiness. Restoring the branch and rechecking produced fresh evidence against the original SHA without another implementation.
- Fixture usage is simulated. Manual test entry exercises the review gate. It does not independently assess mobile usability.

## Separately authorized subscription evaluation

The owner authorized up to ten calls on two disposable repositories. I used seven Codex CLI invocations through ChatGPT, including one schema rejection. There was no API fallback, private code, push or deployment. I reviewed each proposal before starting its queue. The evaluation stopped at readiness and left owner acceptance separate. See the [exact briefs, reviewed proposals, CLI usage and observed results](phase-three-live.json).

The two variations were new to this run. The local harness used the same Setup, authenticated planning, approval, execution and verification paths as the synthetic trial, with the signed-in CLI and a call limit. There was no supplied task list. The trial included fixes while running and is a diagnostic sample of two projects.

### New app

> A freelance editor needs a single-session quote calculator. Enter a client name, hours and hourly rate. Show the client and the quote amount in USD with two decimal places. Let me mark the quote accepted and see that status without losing the amount. For example Pine Press, 3 hours at 15.50 comes to 46.50. One quote at a time. No tax, storage, sending or billing.

Codex rejected the initial strict output schema. Changing tagged variants to `anyOf` allowed a proposal. It covered all requested outcomes and exclusions. It assumed positive decimals, nearest-cent rounding and a Pending status on replacement. It added a useful replacement example for Oak Books. The last sentence of its task description was truncated. The worker handoff now includes the approved examples and exclusions independently.

One approved task produced `7ac6ba80102a51ed9adae7cd8832f854ed46b20d`. The baseline passed but all three browser journeys failed after 168 s including review time. The sandbox blocked native form submission. I requested a change to work with submission blocked, keeping the journeys identical. The replacement proposed a direct click handler. I approved one further task. At `15b94c70821418dbd354045f3dbf329a533a5459` the clean baseline and all three checks passed. Pine Press retained $46.50 on acceptance and Oak Books replaced it with a pending $50.00 quote. The correction took about 203 s from the first failed verification, including proposal review and scheduled reconciliation. Planner and worker instructions now describe the sandbox restriction.

### Existing project

> In my task list, let me see only finished tasks. I need to be able to reopen a finished task right there, then show all tasks again without losing either item. Preserve existing task names and toggle behavior. Session only, no new storage or dependencies.

The proposal covered both directions of the completion toggle and preserved names and order. It assumed a single filter button and an explicit empty state. No requested outcome was omitted and no scope edit was needed. One approval and one attempt produced `1ffa52c37ecb22f4bffb27933448b87aeb8fe95a`. The baseline and both journeys passed. The original tests and notes stayed intact. Elapsed time was 245 s including the wait for the quote correction.

Six successful calls reported 370,386 input tokens, including 282,502 cached tokens, and 6,438 output tokens. The rejected request reported no usage. These counts do not establish remaining subscription quota or a monetary charge. The two results support the [bounded local workflow](../architecture/brief-to-alpha.md). They do not establish a success rate for arbitrary briefs, framework apps or autonomous repair.
