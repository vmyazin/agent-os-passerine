# Phase 2 implementation plan

## Follow-up decision · 2026-12-21

Tasks 3 and 4 use an offline Playwright process for screenshots and interaction replay, plus a tool-free Claude Code client. The browser receives pixels and bounded text. Google remains unavailable pending enforceable account and tool restrictions. See the [operator guide](../../architecture/supervision.md), [client limits](../../architecture/claude-subscription.md) and [trial](../phase-one-trial.md). The two seeded visual versions demonstrate comparison. The separate database fixture verifies feedback chaining without consuming an additional live call.

## File map

- packages/core/src/persistence.ts:518-546 and packages/adapters/src/persistence/{schema.ts:170-194,in-memory.ts:264-350,neon-repository.ts:434-468} store project documents with revision checks.
- apps/control-plane/src/application/control-plane-service.ts:1964-2050,2372-2820 and packages/adapters/src/trigger/workflow.ts:2350-2800 connect decisions, milestones and owner permissions.
- apps/control-plane/app/page.tsx:11-85 and app/projects/[id]/page.tsx:30-316 expose supervision. New review and action routes use authenticated server-side projections.
- packages/core/src/model-catalog.ts:127-148 and packages/adapters/src/codex/{client,worker}.ts handle provider choices.
- Do not modify old migrations, generated wiki, deployment settings, user repositories, provider sign-ins or existing approval records.

## Tasks

- [x] Add a CAS document API, migration and repository parity tests. Run `pnpm db:check` and `pnpm test:integration` on disposable PostgreSQL.
- [x] Add memory, an outcome-linked feedback queue and explicit grants in core and the application service. Test with `pnpm turbo run test`.
- [x] Add review evidence, isolated browser preview, cross-project activity and milestones. Exercise task feedback, revision comparison and operator actions in `pnpm exec playwright test`.
- [x] Extend the worker settings with supported CLI clients, quota visibility and paid-switch consent. Verify using local fake clients with `pnpm --filter @agentos/adapters test src/codex`.
- [x] Record the trial and limitations in docs/codex/phase-one-trial.md. Verify lint, types, tests, schema, browser and synthetic branches.

## Verification · 2026-12-21

- The workspace lint, typecheck and test run passed 14 Turbo tasks. The suites reported 1,600 passes and 45 environment-dependent skips. The local PostgreSQL 16 integration runs passed 43 cases in UTC and the same 43 in America/Sao_Paulo. The remaining two cases require the Neon HTTP test environment.
- All 15 Playwright scenarios passed, including navigation by keyboard, a 390-pixel dashboard, desktop and mobile comparisons, clicking inside the offline preview, feedback and agent changes using placeholder credentials. The onboarding scenario creates a disposable project, changes consent, runs its baseline and grants and withdraws a milestone. Migration validation passed.
- A production build needs the production origin and auth variables passed through Turbo. The local build used a reserved HTTPS example origin, a temporary random session secret and fake OAuth identifiers with `pnpm turbo run build --env-mode=loose --force` under a clean environment. No deployment or shared database migration was performed.
