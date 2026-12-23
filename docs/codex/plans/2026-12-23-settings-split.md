# Settings split plan

## File map

Paths under apps/control-plane relative to 3904876.

- app/layout.tsx:24-48, src/ui/app-rail-nav.tsx:15-135, icons.ts:65-210, app/globals.css:130-200,1284-1337,1530-1567,3050-3110 for navigation and responsive presentation.
- app/configuration/page.tsx:1-114, app/projects/[id]/page.tsx:120-142, app/page.tsx:224-236, src/ui/local-setup.tsx:375-390, run-model-selector.tsx:89-185, provider-key-settings.tsx:15-180 and time-zone-selector.tsx:45-95. Add app/settings/page.tsx and app/projects/[id]/settings/page.tsx.
- src/ui/configuration-editor.tsx:1-194 and setup-wizard.tsx:139-420,575-733 share review state and controls.
- src/application/control-plane-service.ts:1813-1858, src/http/contracts.ts:176-192, app/api/configuration/plan/route.ts:1-37, app/api/setup/apply/route.ts:25-83 and new src/http/configuration-preview.ts bind previews.
- src/http/setup-routes.test.ts:265-321, src/ui/local-setup.test.tsx:75, repository tests/e2e/scaffold.spec.ts:50-105 and settings browser coverage. Update .claude/launch.json and architecture docs.

Do not modify CLI apply, worker, persistence, credentials, generated wiki or main checkout.

## Tasks

- [x] Implement and test preview contract and shared editor. Run `pnpm --filter @agentos/control-plane test`.
- [x] Implement routes, connections, preferences and navigation. Run `pnpm --filter @agentos/control-plane typecheck` and ESLint.
- [x] Update docs, launch registry and browser tests. Run `pnpm exec playwright test`.
- [x] Smoke test both layouts at 1366 × 840 and 390 × 844 and compare overflow, project targeting and apply behavior.

## Verification

The worktree started at 3904876 and fast-forwarded to 79bd9fa for the ink-blue palette before the final run. TypeScript, ESLint, Prettier, 414 control-plane tests and 20 Playwright tests passed. The desktop and mobile runs measured zero horizontal overflow in the settings pages and editor. Two disposable projects confirmed wrong-project rejection. Two tabs confirmed stale revision rejection and a fresh diff against the newer revision. A disposable provider key and six timezone changes exercised account settings without calling a model provider.
