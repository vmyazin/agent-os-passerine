# Immediate start and visible alpha progress

Status: Approved design

## Context

A local approval can sit for a full scheduler interval while the project says running. The long proposal also pushes the first task and its run link below the fold.

## Goals

- Give immediate feedback on submission. Show the saved brief, planning, decisions, dispatch, active task, checks and review on the project and homepage. Indicate when input is needed and link to live activity.
- Start only the approved queue immediately after durable authorization. Preserve the existing claim, replay, pause, grant, budget and recovery rules.
- Keep the proposal expanded for approval. Collapse the approved document during work and bring evidence and controls forward. Update visible pages automatically without losing edits or reporting invented milestones.

## Non-goals

No implicit planning consent, new model calls on refresh, changes to execution limits, automatic merge, new queue infrastructure or change to the periodic recovery schedule.

## Scope and implementation boundary

Limit dispatch to the alpha approval handler, its activation result and the existing control-plane backlog advancement path. Render a shared status derived from persisted alpha, queue and run state on the two pages. Keep the worker, credentials, database schema and verification policy unchanged.
