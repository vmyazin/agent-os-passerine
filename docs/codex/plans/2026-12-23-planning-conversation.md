# Planning conversation implementation

## Follow-up decision · 2026-12-23

A live review-only response failed the plan consistency check. This updates the first implementation task. In brief-only mode, request checks nested under ordered tasks, construct references locally and validate the resulting plan with the existing parser. Keep verified delivery, file access, approval and billing boundaries unchanged. Allow one explicitly authorized Codex retry from the saved test conversation.

- [x] Add packages/adapters/src/codex/brief-proposal.ts:1-100 and update alpha-planner.ts:42-140 and scripts/trial-alpha-fixture.mjs:140-160. Test the adapter with pnpm --filter @agentos/adapters test src/codex.
- [x] Revise src/ui/alpha-progress-model.ts:74-86 and verify with pnpm typecheck, pnpm lint and the existing preview on 3396.

## File map

- apps/control-plane/app/api/alpha/route.ts:60-80, src/application/alpha-planning.ts:12-144, alpha-source.ts:63-85, alpha-plans.test.ts:39-116 and new turn tests
- packages/adapters/src/codex/alpha-planner.ts:1-128, related tests and error classification
- apps/control-plane/app/projects/[id]/page.tsx:138-200, src/ui/alpha-plan.tsx:1-740, alpha-progress.tsx:72-139, alpha-progress-model.ts:24-110, project-answer-form.tsx:1-84, new conversation and proposal components, app/globals.css:3414-3804
- packages/adapters/scripts/alpha-browser.mjs:114-124 and 275-850, tests/e2e/alpha.spec.ts:34-179, .claude/launch.json:3-15, README.md:19-41, docs/architecture/brief-to-alpha.md:10-50 and docs/architecture/codex-subscription.md:12

Do not modify project permissions, subscription confirmation, execution grants, baseline commands, publication, Trigger.dev or the main checkout.

## Tasks

- [x] Validate and reserve a turn in the route and application, classify adapter failures and verify request replay with pnpm --filter @agentos/control-plane test and pnpm --filter @agentos/adapters test src/codex.
- [x] Implement the planning panel, question and proposal UI, progress and export. Verify with pnpm typecheck and pnpm lint.
- [x] Cover mobile planning and the verified build path with pnpm exec playwright test tests/e2e/alpha.spec.ts and PASSERINE_ALPHA_PORT=3397 pnpm test:alpha.
- [x] Document the new actions and inspect a local preview on port 3396. Check git diff --check.
