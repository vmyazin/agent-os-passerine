# Phase 3.2 · Continuity and reliability

Status: Implemented, awaiting owner review

## Context

An external assessment of `main` at `f7be6d9` found three ways to lose continuity. All three were confirmed in the code.

- New features stopped defaulting to the accepted app after a scope change was declined. The same happened while a change was pending, building or failed.
- A repository brief request was visible only in the tab that sent it. A refresh offered the button again and could spend a second request.
- Editing a repository draft removed the record of its agent, commit and files.

The browser trial covered manual briefs only, and several documents described an executor removed in September.

## Goals

- Start new features from the newest delivery with valid evidence until the owner closes the plan with a fresh brief or a later check withdraws that evidence.
- Record a repository brief request before calling the model. Show the same state on the project, in other tabs and on Home. Require an explicit retry after a failure or interruption.
- Keep the source of a repository draft through edits, proposals and scope changes, and say when the owner has edited it.
- Cover both journeys in the browser trial. Align the roadmap, progress log and architecture documents with the current executor.

## Non-goals

No automatic retry, provider fallback, new permission, database migration, multi-file delivery or repair loop. Changes to an existing repository remain limited to one root `index.html`. A trial on a private repository needs the owner's selection and quota.

## Scope and implementation boundary

`lastVerified` in `feature-history.ts` walks immutable alpha revisions and reads their evidence. It changes only the suggested base. `resolveChain` and publication checks stay authoritative.

`extractRepositoryBrief` reserves a `drafting` revision through `alphaChange`, which already provides receipts and an optimistic revision. This replaces the separate request document. The record schema accepts an empty brief only while drafting or after that draft is discarded. Existing records parse unchanged.

`briefOrigin` gains an `edited` flag. It remains attribution and never authorizes execution.
