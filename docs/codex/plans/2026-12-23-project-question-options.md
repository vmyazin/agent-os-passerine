# Project question options

**Follow-up decision, 2026-12-23.** Task 3 adds the mobile selection check to tests/e2e/alpha.spec.ts:109-148 and runs the complete browser suite with `pnpm exec playwright test` because the shared store can retain a discarded draft between suites.

## File map

- packages/core/src/alpha-plan.ts:136-196 and packages/adapters/src/codex/alpha-planner.ts:34-51 govern questions.
- apps/control-plane/src/ui/alpha-plan.tsx:134-314, alpha-progress.tsx:71-125, inbox-view.tsx:218-280, mutation-forms.tsx:548-580, radio-group.tsx:5-44 and apps/control-plane/app/globals.css:2470-2520,3016-3170 present them. Add src/ui/project-answer-form.tsx.
- apps/control-plane/app/api/test/seed/route.ts:350-370, tests/e2e/scaffold.spec.ts:344-380, packages/adapters/scripts/trial-alpha-fixture.mjs:20-31 and alpha-browser.mjs:276-308,517-520 exercise both flows.
- Do not modify approval, execution, persistence, authentication, or billing code.

## Tasks

- [x] Implement planner validation and legacy reads. Extend alpha-plan.test.ts, alpha-planner.test.ts and alpha-plans.test.ts. Verify with `pnpm turbo run build test --filter=@agentos/core --filter=@agentos/adapters`.
- [x] Implement the shared form and question layout in the mapped UI files. Verify with `pnpm --filter @agentos/control-plane typecheck` and `pnpm --filter @agentos/control-plane test`.
- [x] Update the mapped fixtures and browser assertions. Register the preview in .claude/launch.json and parameterize scripts/dev.sh. Run `pnpm test:alpha` and `pnpm exec playwright test tests/e2e/scaffold.spec.ts`. Inspect both sizes locally.
