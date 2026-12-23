# Build from the project page

Status: Approved design

## Context

Brief-only proposals have no verified source. The project page offered export or revision, leaving no route to a working local app.

## Goals

Keep the existing plan and conversation through review, connection, local setup, approval, progress, interactive testing and acceptance. Summarize the plan first, then disclose checks and permissions. Use an explicit subscription and an approved test command. A baseline or selection failure must preserve the proposal. Offer a portable plan for temporary sessions. Use the durable local development runtime for restart recovery.

## Non-goals

No metered execution, automatic merge, changes to trust roots, automatic billing consent, or arbitrary application servers. The deliverable remains an offline index.html. Do not migrate live sessions automatically.

## Scope and implementation boundary

The project page and AlphaPanel own navigation. prepareAlpha in alpha-planning.ts binds a new revision of the existing plan using alphaContext and parseAlphaPlan. The setup API remains the only path for granting local configuration. approveAlpha independently rechecks authority and source. Only a reviewed revision can be opened by AlphaAppControl under the existing script sandbox with the local control plane as permitted parent. Keep the separate durable development launcher as an integration dependency. Leave workers, grant verification, acceptance, publication and production configuration unchanged.

## Follow-up decision · 2026-12-23

The private socket-backed development instance can wait a minute between each task and another minute before final checks. Use the existing single-flight reconciliation loop at ten-second intervals on that instance. Keep the configured remote database interval and production scheduling unchanged.

## Follow-up decision · 2026-12-23 · Failed first task

Codex looked for the host checkout’s AGENTS.md when its disposable workspace lived inside a repository. Stop ancestor discovery in packages/adapters/src/codex/client.ts without granting access to the parent checkout. Allow the Node runtime to read the macOS system OpenSSL configuration file to run the approved tests. Keep write and network permissions unchanged. A failed first task may return the same plan to review only after the queue has stopped and no task succeeded. Do not inherit approval, start work, send a planning request, retry a discovery or bypass capacity checks. Keep the failed run in history. Replace inapplicable generic controls on failed plan runs with a link to the project.

## Follow-up decision · 2026-12-23 · Approved decisions in implementation

The counter trial demonstrated that a single example can pass numerically while missing the approved behavior. Extend the existing feature specification in packages/core/src/delegation.ts with the approved summary, recent question and answer pairs, and the exact browser matching rules. Preserve the linked checks, grant, task scope, schema limits, verifier and separate acceptance decision. The operator may test the app before accepting it.
