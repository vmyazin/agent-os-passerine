# Feature preview implementation

## File map

Paths relative to apps/control-plane except packages.

- src/application/control-plane-service.ts:880-966,3389-3420 and new src/application/feature-history.ts build the feature list and choose the default.
- app/projects/[id]/page.tsx:55-146,421-445, app/runs/[id]/page.tsx:60-72,325-405, src/ui/alpha-plan.tsx:189-192,461-482, src/ui/start-run-form.tsx:15-120 and new src/ui/feature-preview.tsx connect the picker and follow-up UI.
- src/local-system/review.ts:49-95, alpha-app.ts:40-100, new feature-preview.ts, app/api/alpha/app/route.ts:24-85, src/ui/alpha-app-control.tsx:7-145 and packages/adapters/src/local-git/index.ts:1 expose pinned static assets. src/ui/mutation-forms.tsx:274-420 owns developer preview states.

## Do not modify

Do not modify the sealed verifier, current project branches, grant rules, old approvals, default branch or production execution policy. Keep managed test runs on their own branch.

## Tasks

- [x] Verify feature history and base selection with pnpm --filter @agentos/control-plane test.
- [x] Test isolated multi-file delivery with local Git and Chromium, including disallowed paths and stopping.
- [x] Check the project and run controls with pnpm typecheck and pnpm lint.
- [x] Verify the original heading, then start a Codex follow-up from the working counter on port 3406 and click through the result.

## Follow-up decision · 2026-12-23

Extend the project and run form task to check the existing depth limit before submission in src/application/control-plane-service.ts:2445-2480. The new branch was delivery three of three. Preserve the suggested commit and show the required merge. Verify with src/application/control-plane-service.test.ts:3460-3505 and a read-only form check. Cover feature selection and isolated asset handling in src/application/feature-history.test.ts, src/local-system/feature-preview.test.ts and src/local-system/alpha-app.test.ts.

## Live verification

The run-page link opened the earlier standalone heading and the project picker loaded the counter. The Codex feature run used the counter revision as its exact parent. The new preview rendered the sky-blue heading and counted from zero to six by twos in Chromium at desktop and phone widths. Both forms then selected this combined revision. The main branch and alpha acceptance were left untouched.
