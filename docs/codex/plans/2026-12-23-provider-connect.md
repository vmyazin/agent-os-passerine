# Connect local subscriptions

## Follow-up decision · 2026-12-23

Extend the third task to exercise in-app confirmation and one-click selection with the existing disposable clients in packages/adapters/scripts/supervision.mjs:15-16,72-75,135-152. Use port 3395 because macOS Remote Management occupies 3283. Verify with `PASSERINE_SUPERVISION_PORT=3395 pnpm test:supervision`.

## File map

- packages/adapters/src/codex/claude.ts:24-51 and CLI fixtures in claude.test.ts:22-40, worker.test.ts:30-40 and scripts/trial-claude.mjs:1-16
- scripts/dev.sh:7-13, .env.example:32-41 and .claude/launch.json:3-10
- apps/control-plane/src/application/{runtime.ts:609-611,782-796,alpha-planning.ts:52-55,control-plane-service.ts:1190-1200,1265-1280} and new local-subscriptions.ts
- apps/control-plane/app/settings/page.tsx:20-35, app/globals.css:1330-1435 and src/ui/{provider-key-settings.tsx:40-300,run-model-selector.tsx:38-159} plus new subscription controls and confirmation endpoint
- tests/e2e/supervision.spec.ts:265-280 and docs/architecture/{codex,claude}-subscription.md:1-15

Do not modify migrations, authentication policy, model pricing, authorization gates, project settings, publication or verification code.

## Tasks

- [x] Correct Claude arguments and fixtures. Verify with pnpm --filter @agentos/adapters test src/codex.
- [x] Implement gated discovery and local confirmation in the control plane and launcher. Verify with pnpm --filter @agentos/control-plane test src/application.
- [x] Build subscription controls, keep key management and update browser tests. Verify with pnpm exec playwright test tests/e2e/supervision.spec.ts -g 'project settings review'.
- [x] Document setup and smoke-test in Brave with PASSERINE_DEV_HOST=127.0.0.1 PASSERINE_DEV_PORT=3394 npm run dev. Run pnpm --filter @agentos/control-plane typecheck and git diff --check.
