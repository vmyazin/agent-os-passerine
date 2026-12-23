# Feature workflow UI plan

## Follow-up decision · 2026-12-23

The mobile browser fixture exposed a missing artifact store. Extend the Inbox task to retain the redacted title from the loaded run in `apps/control-plane/src/application/control-plane-service.ts:3630-3656` when evidence is unavailable. Cover this in `control-plane-service.test.ts:2045-2060`. Give the seed an isolated artifact directory in `playwright.config.ts:14-23` to exercise the full test disclosure. The existing response shape and approval rules stay intact.

## File map

Paths under apps/control-plane unless indicated. Line ranges refer to bdaeece.

- app/projects/[id]/page.tsx:98-434, src/ui/start-run-form.tsx:16-102, src/ui/commit-feed.tsx:1-124 and src/ui/alpha-plan.tsx:15-459 coordinate start, summary, limits and approval.
- src/ui/alpha-progress.tsx:98-140 and src/ui/alpha-review.tsx:78-232 present status and checks.
- app/inbox/page.tsx:35-85, src/ui/inbox-view.tsx:60-208,404-510 and src/ui/inbox-view-model.ts:98-120 present decisions.
- app/runs/[id]/page.tsx:98-448, src/ui/run-step-timeline.ts:100-240 and src/ui/copy-log-button.tsx:8-50 present results and diagnostics.
- app/globals.css:277-306,871-1200,2188-2245,3016-3240 provide responsive layout.
- Repository root tests/e2e/{alpha,scaffold,supervision}.spec.ts:40-460, packages/adapters/scripts/alpha-browser.mjs:130-520, .claude/launch.json:1-40 and docs/architecture/brief-to-alpha.md cover verification.

Do not modify API routes, persistence, worker, policy, production configuration or main checkout.

## Tasks

- [x] Implement project and review files above. Verify with `pnpm --filter @agentos/control-plane typecheck`.
- [x] Implement Inbox, run and style files above. Verify with `pnpm --filter @agentos/control-plane test`.
- [x] Update test files, launch settings and guidance. Run `pnpm exec playwright test` and `PASSERINE_ALPHA_PORT=3397 pnpm test:alpha`.
- [x] Repeat both browser paths with disposable projects at 1366 and 390 px. Measure overflow and action positions using Playwright.
