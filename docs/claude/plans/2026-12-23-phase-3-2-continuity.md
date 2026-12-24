# Plan: Phase 3.2 continuity

Spec: [continuity and reliability](../specs/2026-12-23-phase-3-2-continuity.md)

## File map

| Area                | Files                                                                                                                |
| ------------------- | -------------------------------------------------------------------------------------------------------------------- |
| Record schema       | `packages/core/src/alpha-plan.ts`                                                                                    |
| Suggested base      | `apps/control-plane/src/application/feature-history.ts`                                                              |
| Drafting and origin | `repository-brief.ts`, `alpha-plans.ts`, `alpha-planning.ts`, `alpha-revisions.ts` in the same folder, `/api/alpha`  |
| Project page        | `alpha-plan.tsx`, `planning-conversation.tsx`, `alpha-progress-model.ts` in `apps/control-plane/src/ui`              |
| Browser trial       | `alpha-browser.mjs`, `alpha-existing.mjs`, `trial-alpha-fixture.mjs`, `trial-cli.mjs` in `packages/adapters/scripts` |

Do not modify `resolveChain`, publication, verification, delegation grants, database migrations or `.qoder/repowiki`.

## Steps

- [x] Walk alpha history for the last verified delivery. Cover pending, declined, building, failed, withdrawn and fresh states.
- [x] Reserve the drafting revision before the model call. Cover replay, a second tab, failure, expiry and a manual brief saved meanwhile.
- [x] Preserve the brief origin through edits and scope changes.
- [x] Show drafting, interruption, failure and attribution in the project and on Home.
- [x] Extend the browser trial with the declined change and the repository brief.
- [x] Update the roadmap, progress log, architecture documents and README.

## Verification

```sh
pnpm typecheck && pnpm lint && pnpm format:check && pnpm db:check
pnpm test
pnpm test:integration
pnpm test:e2e
pnpm test:alpha
pnpm test:supervision
node scripts/phase-one-trial.mjs --fixture
```

Run the browser commands one at a time. They share the Next.js build directory.
