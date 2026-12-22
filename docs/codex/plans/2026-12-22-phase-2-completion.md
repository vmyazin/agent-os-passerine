# Phase 2 completion plan

## Follow-up decision · 2026-12-22

The owner added a sixth priority. Extend the documentation review to README.md and verify its commands and stated capabilities against the implementation.

The busy-project trial also showed that completion could occur outside the creation-time window. Task 1 now includes sorting Home and Inbox by update time while preserving creation-time cursor scans. The local merge check uses the existing head resolver and a restricted Git ancestry query in packages/adapters/src/local-git/git.ts:22-133. The browser trial runs in packages/adapters/scripts/supervision.mjs and its test-only transport.

[Both jobs passed on Ubuntu](https://github.com/vmyazin/agent-os-passerine/actions/runs/50977026184), but the setup scenario needed one retry. Task 5 now also covers the first click after navigation. In apps/control-plane/src/ui/backlog-forms.tsx:121-180 use the editor's existing readiness check for backlog creation. Verify the initial disabled state in apps/control-plane/src/ui/components.test.ts:14-25 and the enabled flow in tests/e2e/supervision.spec.ts:143-198 with pnpm test and pnpm test:e2e.

## File map

- packages/core/src/persistence.ts:580-660 and packages/adapters/src/persistence/{in-memory.ts:1012-1128,neon-repository.ts:1315-1436} supply pending records independent of history.
- apps/control-plane/src/application/control-plane-service.ts:2365-2446,3457-3632 and runtime.ts:771-780 validate the merged base and project the inbox.
- apps/control-plane/app/page.tsx:17-42, app/projects/[id]/page.tsx:51-69 and src/ui/{milestone.tsx:118-124,backlog-view-model.ts:48-78} show actionable states.
- packages/adapters/scripts/phase-one.test.mjs:340-425 and scripts/phase-one-trial.mjs:16-83 provide the disposable integration harness.
- .github/workflows/ci.yml:12-61, package.json:10-25 and docs/roadmap.md:15-23 hold verification and status.

Do not modify generated wiki pages, old migrations, existing credentials, deployment settings or user repositories.

## Tasks

- [x] Implement pending queries, views and regressions in the persistence and service files. Verify with pnpm test and pnpm test:integration.
- [x] Check local merge evidence in resolveChain and correct paused guidance. Verify with node scripts/phase-one-trial.mjs --fixture.
- [x] Add an isolated browser trial under scripts and packages/adapters/scripts. Verify with pnpm test:supervision.
- [x] Assert the second subscription fixture uses saved memory in the same trial. Verify with pnpm test:supervision.
- [x] Repair the CI workflow, run pnpm format:check, pnpm lint, pnpm typecheck, pnpm test, pnpm test:integration and pnpm test:e2e. Update the roadmap and record remote check results.
- [x] Review README.md:1-51, correct stale setup instructions, describe execution and preview limits, and verify links and the local launch.

## Local verification · 2026-12-22

The workspace checks passed on Node.js 24.18.0 and pnpm 11.12.0. The default suite passed 1,601 tests with 46 database cases skipped. All 44 integration cases passed separately on temporary PostgreSQL 16. The two publisher cases also passed using the test-only local Neon transport. The production build with temporary auth settings, 15 Playwright scenarios, eleven-call Git fixture and [cross-worker trial](../phase-two-trial.md) passed. The README migration command applied all 29 migrations to an empty disposable database. The sample loaded on port 3271 and its comparison displayed both revisions.

## Hosted verification · 2026-12-22

[GitHub Actions](https://github.com/vmyazin/agent-os-passerine/actions/runs/50975624666) passed PostgreSQL integration, baseline sandbox tests and the production build. Three browser scenarios failed on Ubuntu. The import test now owns a 26-commit repository, folder selection follows the host platform and CI checks sandboxed Chromium with a synthetic page. All 15 browser cases passed locally after these changes. The [PR checks](https://github.com/vmyazin/agent-os-passerine/pull/2/checks) track both hosted jobs for the latest revision.
