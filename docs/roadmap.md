# Passerine delivery roadmap

The [vision](vision.md) describes the destination. Each phase ends with a demonstration. Dates and delivery percentages would be speculative until the first trials establish throughput.

## 1. Reliable delegated execution · demonstrated on sample repositories

**Owner experience.** Open an existing local Git project or create a small new one. Confirm the test command, agent, budget and working area. Queue a few well-defined tasks, change their order before they start, and come back to tested branches. Intervention in one project leaves the others free to progress.

**Build first.** Bound local concurrency, release capacity during human waits, make the task queue editable and recoverable, add a Codex worker and simplify onboarding. Introduce scoped delegation while preserving the current approval path. See the [specification](codex/specs/2026-12-21-delegated-execution.md) and [implementation plan](codex/plans/2026-12-21-delegated-execution.md).

**Exit.** Three projects with two or more tasks each. Hold one for a decision and finish both others. Restart the worker, resume the held project and inspect independently verified local branches. Record failures and intervention time. Repeat on representative repositories with explicit authorization before claiming live success.

The [trial report](codex/phase-one-trial.md) records the six authorized ChatGPT tasks and a separate failure and recovery exercise. Private application repositories remain untested.

## 2. Supervision and feedback · demonstrated with local Git and synthetic workers

**Owner experience.** Open one page to see what changed, what needs a decision and what is ready to test. Reply directly to a change.

**Build.** Project memory, milestone views, a cross-project inbox, an activity feed with revision-bound desktop and mobile screenshots, isolated previews and feedback linked to tasks. Extend the provider settings to supported subscription clients and API providers. Surface quota exhaustion and require permission for paid fallback.

**Exit.** From the homepage, identify a blocked project, exercise a delivered flow, request a visual change and compare its next revision without using a terminal. Switch agents without losing the decision.

See the [specification](codex/specs/2026-12-21-supervision.md), [implementation plan](codex/plans/2026-12-21-supervision.md) and [operator walkthrough](architecture/supervision.md). The [completion trial](codex/phase-two-trial.md) follows a browser request through approval, verified Git publication and desktop and mobile comparison. A decision saved before switching synthetic workers changes the delivered page. The [CI checks](https://github.com/vmyazin/agent-os-passerine/pull/2/checks) include the browser trial and a fourth delivery after a local merge. The trial uses self-contained HTML and local PostgreSQL. It does not establish live Claude Code behavior or general framework preview support. [Google client constraints](architecture/claude-subscription.md#google-clients) remain open.

## 3. From brief to alpha

**Owner experience.** Give an outline, answer material questions and approve a proposed alpha scope once.

**Build.** Turn the brief into milestones, dependencies, exclusions and testable outcomes. Generate ordinary backlog items so owner-written and generated tasks share one execution path. Show a proposed scope change when a discovery invalidates the plan.

**Exit.** Deliver a small application from a brief without the owner writing tasks. Demonstrate every agreed journey on a fresh checkout and present known gaps for review.

The [approved scope](codex/specs/2026-12-22-brief-to-alpha.md) and [implementation plan](codex/plans/2026-12-22-brief-to-alpha.md) start with a single-page invoice tracker, then add a filter to an existing task list. Both trials require the original checks and all agreed journeys to pass at the final commit. The [trial record](codex/phase-three-trial.md) separates repeatable browser checks from live planning results. [Operator instructions](architecture/brief-to-alpha.md) cover planning consent, approval limits and recovery.

The [Phase 3.1 validation](codex/phase-3-1-validation.md) covers displayed evidence, configuration recovery, daily capacity and worker discoveries.

## 4. Autonomous development team

**Owner experience.** Manage several product outcomes and choose when to review milestones.

**Build.** Assign specialized workers by capability, price and availability. Schedule independent tasks within one repository only when workspace isolation and integration checks can detect conflicts. Add bounded repair, independent quality review and portfolio-wide resource limits.

**Exit.** Deliver and verify multiple milestones while handling a failed check, an unavailable provider and a cross-task conflict. Escalate unresolved conflicts with evidence. Stay within the owner's limits.

## Investment rules

Keep the project registry, Postgres history, Git isolation, policy checks, tests, inbox, budget enforcement and preview support. Hide routine configuration behind validated defaults. Retire unsupported execution choices from new-work screens while preserving history. Delete legacy paths only after replacement coverage and a migration check. Do not build a second general-purpose coding agent or introduce a hosted scheduler during Phase 1.

Track accepted tasks per attempted task, first-pass verification rate, owner interventions per accepted task, time blocked by unrelated projects, time to first reviewable change and usage per accepted task. Separate subscription usage from metered spend and mark unavailable data as unknown.
