# Draft a brief from an imported repository

Status: Approved design

## Context

Owners importing an existing project already have product context in their documentation and code. A blank brief asks them to repeat it.

## Goals

- Offer one named model request alongside confirmation for local and GitHub imports. Show data scope and billing, preserve plain import and require selection for a metered request.
- Open the project immediately. Draft from bounded excerpts of committed documentation and source on the confirmed branch. Describe existing behavior, users and constraints, and flag gaps without inventing future work.
- Save an editable draft with its revision and evidence paths. Preserve existing work, survive refresh after saving and support manual entry or an explicit retry on failure.

## Non-goals

No automatic proposal, repository execution, checkout, background worker, provider fallback, raw file persistence or automatic updates to an existing brief.

## Scope and implementation boundary

ImportProjectDialog and AlphaPanel hand a one-time selection to the session-only alpha API. Repository readers resolve registered identities and read regular blobs. The planning adapter makes a single structured inference in isolation. Only the alpha draft and a request receipt are written. Inspection, import API authorization, execution grants and publication remain independent.
