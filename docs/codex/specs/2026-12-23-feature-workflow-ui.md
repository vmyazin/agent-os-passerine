# Adding a feature

Status: Approved design

## Follow-up decision · 2026-12-23

The mobile browser fixture exposed a missing artifact store. Extend the Inbox task to retain the redacted title from the loaded run in `apps/control-plane/src/application/control-plane-service.ts:3630-3656` when evidence is unavailable. Cover this in `control-plane-service.test.ts:2045-2060`. Give the seed an isolated artifact directory in `playwright.config.ts:14-23` to exercise the full test disclosure. The existing response shape and approval rules stay intact.

## Context

The December 23 browser trial found repeated repository paths, approval actions below the first screen, and completed work ahead of the next action. A long local path widened a 390 px viewport by 81 px.

## Goals

- Group direct and planned starts, use one setup link, and keep limits near the work. Show a short source label and one copyable location. Put active work before history and omit empty histories.
- Keep scope, write permissions, sample, exclusions, expiry and consequences visible. Disclose supporting instructions and diagnostics on demand.
- Open linked Inbox requests directly on phones with navigation back to the queue. Present the feature title and distinct requirements once.
- Lead with outcomes and preview safety. Expand failed steps and unresolved evidence. Keep review interactive and summarize accepted work with access to revision, scope changes and evidence.
- Fit phone screens without clipping long paths.

## Non-goals

No changes to authorization, model calls, execution, storage, verification or merge behavior.

## Scope and implementation boundary

Change presentation in ProjectDetailPage, AlphaPanel, PlanDetails, AlphaProgress, AlphaReview, StartRunForm, InboxPage, InboxView, inbox view model, run detail page and RunStepTimeline, with shared styles in app/globals.css. Use existing projections. Update browser assertions, launch settings and guidance. Leave API routes, worker logic, project data and policy untouched.
