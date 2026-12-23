# Project build implementation

## File map

Paths relative to apps/control-plane unless specified.

- app/api/alpha/route.ts:30-170 and src/application/alpha-planning.ts:20-185 handle the transition and src/application/alpha-plans.test.ts:117-805 covers its guards.
- app/projects/[id]/page.tsx:135-195 and src/ui/alpha-plan.tsx:25-644 coordinate the proposal, src/ui/planning-conversation.tsx:56-222 and src/ui/proposal-document.tsx:80-160 present decisions. Add src/ui/project-build.tsx and use src/ui/local-setup.tsx:21-38 and src/ui/subscription-connections.tsx:1-90 for local access. Update src/ui/alpha-progress.tsx:70-130 and app/globals.css:3350-3920.
- src/ui/alpha-review.tsx:140-160, src/ui/alpha-app-control.tsx:20-128 and src/local-system/alpha-app.ts:20-70 host the interactive review. Cover the policy in src/local-system/alpha-app.test.ts:12-43.
- Repository root packages/adapters/scripts/alpha-browser.mjs:360-895 exercises the flow. .claude/launch.json:3-20 names isolated ports.

## Do not modify

- Worker execution, grants, billing policy, merge, production configuration or the independent durable-dev worktree.
- The existing session on port 3271 and its projects.

## Tasks

- [x] Add guarded preparation and transfer to the alpha route and planning service. Verify with pnpm --filter @agentos/control-plane test.
- [x] Build proposal, setup and permission panels in the mapped UI files. Verify with pnpm typecheck and pnpm lint.
- [x] Allow only the local project origin to embed the isolated app and verify acceptance stays separate. Run PASSERINE_ALPHA_PORT=3407 pnpm test:alpha.
- [x] Register 3406 and 3407, smoke-test with a private local database, and hand off the project URL before shipping.

## Follow-up decision · 2026-12-23

Extend the smoke test task to verify an unattended two-task delivery. In apps/control-plane/src/application/local-reconciliation-loop.ts:12-40 shorten the local socket interval. Verify with pnpm --filter @agentos/control-plane test and the isolated development preview.

## Verification notes

The browser trial used synthetic clients and disposable Git repositories. A second run used automatic reconciliation with the private database launcher from the independent durable-dev worktree. The preview on 3406 uses its own database and the counter plan from tests/e2e/alpha.spec.ts. A restart retained the plan. The preview uses local subscription discovery and requires new Claude billing confirmation.

## Follow-up decision · 2026-12-23 · Failed first task

- [x] Restrict root discovery in packages/adapters/src/codex/client.ts:139-236 and client.test.ts:43-90. Verify with pnpm --filter @agentos/adapters test src/codex and a local CLI with a loopback test provider.
- [x] Expose the stopped task and guarded review action in src/application/alpha-revisions.ts:104-157, alpha-plans.test.ts:941-1050, control-plane-service.ts:797-820,4198-4215, app/api/alpha/route.ts:35-200, src/ui/alpha-progress-model.ts:119-240, alpha-plan.tsx:125-680 and app/runs/[id]/page.tsx:60-210. Verify with pnpm --filter @agentos/control-plane test, pnpm typecheck, pnpm lint and local inspection. Do not mutate the operator’s run.

This follow-up overrides the worker exclusion only for the Codex CLI session root and read-only macOS runtime file. Verified that the installed CLI in a nested disposable session ran a synthetic counter command, passed node --test and returned a structured response through a loopback provider. Chromium verified the Add button. The retry test verified a separate queue after renewed approval and preserved the failed attempt.

## Follow-up decision · 2026-12-23 · Counter trial

- [x] Extend packages/core/src/delegation.ts:252-281 and apps/control-plane/src/application/alpha-plans.test.ts:142-176,297-368 to preserve approved context and exact label requirements. This overrides the worker exclusion only for specification content. Do not modify the verifier, grant or published counter branch. Verify with pnpm turbo run build --filter=@agentos/core --filter=@agentos/adapters and pnpm --filter @agentos/control-plane test src/application/alpha-plans.test.ts.
