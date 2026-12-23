# Phase 3.1 validation · 22 December 2026

**All four regression cases passed** against the [Phase 3 design](specs/2026-12-22-brief-to-alpha.md) and [Phase 3.1 criteria](specs/2026-12-22-phase-3-1.md). The implementation and regression suite were tested through `2307a81`, based on `bdaeece`. The [browser trial](../../packages/adapters/scripts/alpha-browser.mjs) used Chromium, disposable Git repositories, local PostgreSQL and synthetic subscription clients. Commit IDs below identify temporary deliveries.

## Owner journeys

| Brief                        | Intervention and time to review                                             | Evidence                                                                                                                                                                                                          |
| ---------------------------- | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New invoice tracker          | One tax answer, two planning calls, one approval, two tasks. 18.12 seconds. | `f1ff6b26b5` passed the clean baseline. Sample Studio showed 30.00 for two units at 12.50 and one at 5.00. Marking paid showed Paid and 0.00. A simulated layout observation unlocked acceptance.                 |
| Filter an existing task list | One planning call, one approval, one task. 6.44 seconds.                    | `f14cc764d5` passed the original tests. Filtering, completing the open item and returning to both tasks worked. Tests and notes were preserved. Moving the delivery branch invalidated readiness until rechecked. |

Neither demo required owner-written tasks or retries. The question survived restart and newer activity. Approval attached a run before reconciliation. The trial exercised a second restart, stale approval, rejected and approved revisions and unrelated projects. The [service tests](../../apps/control-plane/src/application/alpha-plans.test.ts) also cover competing approvals and recovery from interrupted writes.

## Findings

1. **Displayed evidence.** Both `52199095d8` (visible 25.00 with hidden 30.00) and `d75a90945b` (clipped labelled output alongside visible 25.00) passed the baseline and failed automatic verification. Attempts to record a manual pass or accept either result returned HTTP 409. [Focused browser tests](../../tests/e2e/alpha.spec.ts) also distinguish visible nested text from transparent or covered values. This checks observable text in Chromium. It cannot guarantee visual quality or contrast.
2. **Configuration changes.** After acceptance, changing eight tasks per day to seven blocked a replacement under the old configuration. The owner closed it, saved a fresh brief without a model call and explicitly requested planning. The new proposal used the new limit and checked baseline with no inherited parent or grant. Earlier evidence remained readable.
3. **Daily capacity.** A two-task scope with one remaining slot stayed unapproved. Intervening consumption produced a conflict and no queue. Reload showed the remaining count and disabled approval. Tests cover losing the last slots at dispatch without an attempt, atomic reservations, release of unused holds and expiry across midnight UTC.
4. **Supervision.** Home and the project showed the active milestone. A worker reported that gateway credentials exceeded scope on task two. Reconciliation paused delivery without publishing that task. Another sweep left the decision pending. The owner reviewed the suggestion, requested a new proposal, inspected changed checks, access, limits, preserved commit and remaining task, then approved. The replacement continued from task one and passed the automatic checks. The manual layout check remained pending.

## Validation commands

- `PASSERINE_ALPHA_PORT=3295 pnpm test:alpha` passed in 85.63 seconds.
- `pnpm test` passed 1,654 tests. Of 47 skipped database cases, `pnpm test:integration` passed 45 against disposable PostgreSQL. Two publisher cases require the Neon HTTP transport and a migrated database and were left unrun.
- `pnpm test:e2e` passed all 18 browser tests and the production build. `pnpm test:supervision` passed. These ran in an isolated copy, with the supervision port changed from 3283 to 3296 because the original port was occupied.
- `pnpm typecheck`, `pnpm lint` and `pnpm format:check` passed.

These times measure fixtures. The clients supplied synthetic usage values. No live subscription, API billing, push or deployment was involved. The [prior live evaluation](phase-three-trial.md) is separate. This run establishes the orchestration behavior and leaves real model discovery quality unmeasured.
