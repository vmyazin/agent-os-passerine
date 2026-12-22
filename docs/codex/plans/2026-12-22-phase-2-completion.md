# Phase 2 completion plan

## Follow-up decision · 2026-12-22

The owner added a sixth priority. Extend the documentation review to README.md and verify its commands and stated capabilities against the implementation.

## File map

- packages/core/src/persistence.ts:580-660 and packages/adapters/src/persistence/{in-memory.ts:1012-1128,neon-repository.ts:1315-1436} supply pending records independent of history.
- apps/control-plane/src/application/control-plane-service.ts:2365-2446,3457-3632 and runtime.ts:771-780 validate the merged base and project the inbox.
- apps/control-plane/app/page.tsx:17-42, app/projects/[id]/page.tsx:51-69 and src/ui/{milestone.tsx:118-124,backlog-view-model.ts:48-78} show actionable states.
- packages/adapters/scripts/phase-one.test.mjs:340-425 and scripts/phase-one-trial.mjs:16-83 provide the disposable integration harness.
- .github/workflows/ci.yml:12-61, package.json:10-25 and docs/roadmap.md:15-23 hold verification and status.

Do not modify generated wiki pages, old migrations, existing credentials, deployment settings or user repositories.

## Tasks

- [ ] Implement pending queries, views and regressions in the persistence and service files. Verify with pnpm test and pnpm test:integration.
- [ ] Check local merge evidence in resolveChain and correct paused guidance. Verify with node scripts/phase-one-trial.mjs --fixture.
- [ ] Add an isolated browser trial under scripts and packages/adapters/scripts. Verify with pnpm test:supervision.
- [ ] Assert the second subscription fixture uses saved memory in the same trial. Verify with pnpm test:supervision.
- [ ] Repair the CI workflow, run pnpm format:check, pnpm lint, pnpm typecheck, pnpm test, pnpm test:integration and pnpm test:e2e. Update the roadmap and record remote check results.
- [ ] Review README.md:1-51, correct stale setup instructions, describe execution and preview limits, and verify links and the local launch.
