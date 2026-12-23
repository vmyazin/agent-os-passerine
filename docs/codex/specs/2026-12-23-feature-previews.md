# Preview and continue local features

Status: Approved design

## Context

The counter passed its checks. A later heading run started from the starter branch and returned a checkout without a running server. The project exposed only its alpha.

## Goals

Offer every published local feature from the project, including older revisions. Show its commit and parent. Render static modules from the recorded commit in an isolated browser. Keep developer servers opt-in. Choose the latest successful continuation of a verified alpha, even if a newer independent branch exists. Show the base before starting and support deliberate alternatives.

## Non-goals

No automatic merging, acceptance, host execution, changes to approval or chain depth, or changes to the existing alpha verifier. A library without a page or server has no interactive site.

## Scope and implementation boundary

Project and run pages use the same feature history and StartRunForm. Keep resolveChain authoritative. Use revisionRepository in review.ts for repository binding, bounded Git blobs in feature-preview.ts and the existing isolated listener in alpha-app.ts. Only explicit local session requests may start a listener. Pass no repository paths from the browser. Keep alpha evidence separate from feature previews.
