# Passerine product vision

One person should be able to guide several software projects from an idea to a testable alpha. Passerine coordinates coding agents, remembers decisions and brings the owner back when a decision or a hands-on test will change the outcome.

## A day with Passerine

In the morning, describe a new invoicing app. Specify that a freelancer must be able to create a client, issue an invoice, export a PDF and mark it paid. Leave banking integrations out of the alpha. Passerine asks how taxes should work, proposes milestones and estimates the work. Approve the scope, permissions and spending limits.

In another project, open an existing repository and ask for a bug fix. Passerine reads its instructions, records the starting revision, discovers how to build and test it, and reports any baseline failures. Confirm where the agent may work. The two projects can now progress independently.

At lunch the homepage shows a mobile screenshot of the invoice form, a link to try it and one question about rounding. The bug fix is ready for review with a regression test. Reply to the question, leave feedback on the form and move on. The answers stay with the relevant project when a different agent picks it up.

## What the owner sees

- **Needs attention** lists decisions, blocked work and requests to test a specific flow. Show what happens if the owner waits and which other tasks can proceed.
- **Projects** shows the current milestone, completed scope, next task, limits and last meaningful progress. Show unknown estimates honestly. A count of past executions cannot measure completion.
- **Activity** records visible changes, failed checks and recoveries. Link screenshots to the exact revision, viewport and scenario. Use local seed data. For nonvisual changes show the relevant test or example. Keep detailed agent logs one level deeper.
- **Review** opens a runnable preview, reproduction steps and a diff. Feedback becomes a task associated with the original result. The owner controls merging and deployment.

## What Passerine owns

A project holds its brief, repository, decisions, constraints and test instructions. A milestone groups tasks around a user outcome. Each task records acceptance criteria, dependencies, authorized scope and any number of attempts. An attempt records the agent, source revision, cost or quota information when available, outcome and evidence. A retry preserves previous evidence.

Passerine chooses eligible work, enforces limits, schedules agents and verifies their output. Agents implement changes in isolated workspaces. Provider changes must preserve the brief, constraints, last verified revision and outstanding feedback. A provider switch that changes cost or data access needs prior permission.

Support provider-managed sign-in through official coding tools where available, plus separately configured API access. Start with Codex, then evaluate Claude Code, Google Antigravity and other providers against the same tests. Keep account credentials with the provider tool. Never silently fall back from a subscription to a paid API.

## How authority grows

| Mode       | Owner decides                                                     | Passerine handles                                                        |
| ---------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------ |
| Supervised | Each feature specification and its checks                         | Implementation, testing and preparation for review                       |
| Delegated  | Ordered tasks, explicit outcomes, limits and exceptions           | Routine work inside the approved scope, retries and progress reports     |
| Autonomous | Product objectives, exclusions, constraints and release decisions | Planning, decomposition, scheduling, verification and bounded replanning |

Start with delegated execution of owner-defined tasks. Move planning into the system once execution is dependable. Preserve supervised mode for unfamiliar projects. Expanding access, destructive changes, exceeding budgets and release actions always require explicit authority.

## What counts as an alpha

A reviewer can start the product from a known revision and exercise every agreed core journey using documented local data. Each outcome has independent evidence, unresolved defects are listed, and the owner can accept it or return feedback. A screenshot proves appearance. Functional behavior needs a check or a recorded human test. A failed required check keeps the alpha open.

See the [delivery roadmap](roadmap.md) for the order of work.
