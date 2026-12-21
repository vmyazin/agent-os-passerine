# Phase 2 implementation plan

## File map

- packages/core/src/persistence.ts:518-546 and packages/adapters/src/persistence/{schema.ts:170-194,in-memory.ts:264-350,neon-repository.ts:434-468} store project documents with revision checks.
- apps/control-plane/src/application/control-plane-service.ts:1964-2050,2372-2820 and packages/adapters/src/trigger/workflow.ts:2350-2800 connect decisions, milestones and owner permissions.
- apps/control-plane/app/page.tsx:11-85 and app/projects/[id]/page.tsx:30-316 expose supervision. New review and action routes use authenticated server-side projections.
- packages/core/src/model-catalog.ts:127-148 and packages/adapters/src/codex/{client,worker}.ts handle provider choices.
- Do not modify old migrations, generated wiki, deployment settings, user repositories, provider sign-ins or existing approval records.

## Tasks

- [ ] Add a CAS document API, migration and repository parity tests. Run `pnpm db:check` and `pnpm test:integration` on disposable PostgreSQL.
- [ ] Add memory, an outcome-linked feedback queue and explicit grants in core and the application service. Test with `pnpm turbo run test`.
- [ ] Add review evidence, isolated browser preview, cross-project activity and milestones. Exercise task feedback, revision comparison and operator actions in `pnpm exec playwright test`.
- [ ] Extend the worker settings with supported CLI clients, quota visibility and paid-switch consent. Verify using local fake clients with `pnpm --filter @agentos/adapters test src/codex`.
- [ ] Record the trial and limitations in docs/codex/phase-one-trial.md. Verify lint, types, tests, schema, browser and synthetic branches.
