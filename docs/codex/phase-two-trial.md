# Phase 2 supervision trial

On 2026-12-22 a local Chromium session exercised the control plane with disposable PostgreSQL 16 storage, real Git branches and two synthetic subscription clients. The test ran on macOS with Node.js 24. No signed-in providers, API billing, private project inputs or external publication were involved.

## What the browser exercised

1. The Codex fixture delivered a named counter and a coral button on two successive branches in Cedar. From Home the operator clicked inside the isolated page and saw the count change to one.
2. The operator requested a larger button, followed the paused task, saved a randomly chosen padding value in project memory and selected the Claude Code fixture in Configuration. The request contained no numeric size.
3. After Resume, the fixture required the saved decision during specification. While Cedar waited, the test created 50 newer successful runs in another project. Home still displayed the waiting milestone, the unfiltered Inbox offered approval and the Home link opened that request.
4. The operator approved it in the browser. The Claude Code implementation fixture also required the decision and proposed a change to the pinned source. The trusted verifier ran the tests. The resulting Git commit had the reviewed commit as its direct parent and the backlog completed.
5. Home displayed the delivery even though its run started before those 50 records. The browser opened both comparison views, checked the revision labels and decoded the before and after images at widths of 1280 and 390 pixels. Each pair differed.

One successful run changed padding from 16px to 42px, from `9458e0e7047c` to `3e0ac8887535`. These IDs describe the temporary repository. The published branch and its parent were inspected before cleanup.

## Reproduce

Install the prerequisites from the [README](../../README.md), stop other Next servers in this checkout and run `pnpm test:supervision`. The [test driver](../../packages/adapters/scripts/supervision.mjs) uses port 3283 and writes `waiting.png`, `desktop.png` and `mobile.png` under `.turbo/supervision/`. A test-only transport sends the Neon driver's queries to a private socket. The harness triggers the authenticated reconciliation endpoint to avoid waiting for a full timer interval. All owner decisions use the browser.

Run `node scripts/phase-one-trial.mjs --fixture` for [concurrency and repeated feedback](phase-one-trial.md). That separate test verifies the three-delivery pause, a local fast-forward and a successful fourth publication on the same queue.

## Limits

This proves the application can carry decisions between worker integrations and deliver a self-contained page. The clients are deterministic stand-ins. The [earlier live trial](phase-one-trial.md) covered six Codex implementation tasks. Live cross-provider behavior, a hosted Neon endpoint, private application repositories and arbitrary framework previews were outside the exercise.
