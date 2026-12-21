# Phase 2 · Supervision and feedback

Status: Approved design

## Context

The owner needs to see the outcome of a task while several projects are active. The project registry authorizes inspection. A separate local setup and explicit queue grant authorize execution.

## Goals

From Home, see project milestones, waiting decisions, failures, test evidence and recent deliveries. Open a pinned, isolated browser preview, compare desktop and mobile captures, send feedback linked to that revision and follow the resulting task. Preserve project decisions across worker switches. Show quota blockers and require an explicit paid choice. Use the existing inbox, run evidence and backlog.

## Non-goals

No automatic merge, deployment, new planning agent, remote browser service or automatic switching to metered credentials. A screenshot cannot certify functionality. Arbitrary build scripts require separate execution authority.

## Scope and implementation boundary

Extend the existing repository adapters with project-scoped versioned documents. Project memory enters feature requests as a bounded snapshot. Backlogs supply milestones. Only an authenticated operator can approve scope, edit decisions, capture a revision or request follow-up work. Keep publishing and trusted verification in the durable workflow. Bind captures to the delivered commit and viewport. Support self-contained local web deliveries without starting repository commands. Retain the explicit existing developer preview for other apps.

## Acceptance

Demonstrate a blocked project, a runnable interaction, a visual follow-up, two viewport comparisons and durable decisions across an agent change from the browser. Report separately which providers, repositories and tests were actually exercised.
