# Import brief implementation

**Follow-up decision · 2026-12-23** — Task 3 now removes the inspection result panel and replaces the inspection action with inline branch, brief and import controls. Update tests/e2e/scaffold.spec.ts (199–208) and packages/adapters/scripts/alpha-browser.mjs (540–550) to exercise the manual path.

## File map

- packages/adapters/src/{local-git,github}/project-source.ts (1–330 and 330–455), repository-brief.ts (new) and codex/alpha-planner.ts (34–126) handle selection, source reads and inference.
- packages/core/src/alpha-plan.ts (203–250) and apps/control-plane/src/application/{runtime.ts (60–125),repository-brief.ts (new)} own attribution, provider lookup and draft creation.
- apps/control-plane/app/api/{projects/import/inspect/route.ts (1–33),alpha/route.ts (30–160)}, src/http/contracts.ts (473–486), src/ui/{import-project-dialog.tsx (15–290),alpha-plan.tsx (125–410),planning-conversation.tsx (55–330)}, app/projects/[id]/page.tsx (168–185) and app/globals.css (2864–2874) handle consent and review.

Do not modify the import transaction, worker, application of configuration, proposal approval checks, publisher or database schema.

## Tasks

- [x] Add bounded readers and inference to the adapter files above and test with pnpm --filter @agentos/adapters test project-source alpha-planner repository-brief.
- [x] Add the draft action and metadata to the core, application and API files above. Run pnpm --filter @agentos/control-plane test repository-brief alpha-plans project-source-routes.
- [x] Wire the import and project UI, update docs/architecture/project-sources.md, brief-to-alpha.md and .claude/launch.json. Run pnpm turbo run typecheck and exercise import, draft, edit and refresh on the local preview.
