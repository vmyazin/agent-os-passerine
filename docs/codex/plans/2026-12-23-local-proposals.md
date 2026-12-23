# Selected-agent proposals

**Follow-up decision, 2026-12-23** — Task 3 also covers the shortcut on the access review page. A new project lands there before the brief, so the operator needs a visible way to skip execution setup.

## File map

- packages/core/src/alpha-plan.ts:180-241 and packages/adapters/src/codex/alpha-planner.ts:1-54 plus its tests
- apps/control-plane/src/application/{supervision.ts:42-63,alpha-source.ts:56-174,alpha-planning.ts:1-108,alpha-plans.test.ts:42-119} and new alpha-agent.ts
- apps/control-plane/app/{api/alpha/route.ts:63-69,132-142,projects/[id]/page.tsx:58-191,globals.css:3414-3434}
- apps/control-plane/src/ui/{alpha-plan.tsx:1-550,alpha-progress-model.ts:35-190,provider-key-settings.tsx:40-132}
- scripts/dev.sh:7-17, .claude/launch.json:3-14, packages/adapters/scripts/alpha-browser.mjs:120-125,520-630, tests/e2e/alpha.spec.ts:35-70 and docs/architecture/brief-to-alpha.md:9-36
- apps/control-plane/src/ui/{local-setup.tsx:181-195 and 585-600,run-model-selector.tsx:103-110}, tests/e2e/supervision.spec.ts:151-165, packages/adapters/scripts/{alpha.test.mjs:35-60,trial-claude.mjs:18-85,alpha-browser.mjs:815-845}
- README.md:19-41 and docs/architecture/local-setup.md:3-13

Do not modify database schemas, publication or execution policy, baseline commands, login validation or project access permissions.

## Tasks

- [x] Add agent-aware planning and adapter tests. Verify with pnpm --filter @agentos/adapters test src/codex.
- [x] Add server-side selection, request binding, ephemeral key setup and planning-only records. Verify with pnpm --filter @agentos/control-plane test.
- [x] Update project controls, disclosure, progress and browser checks. Verify with pnpm exec playwright test tests/e2e/alpha.spec.ts tests/e2e/supervision.spec.ts and PASSERINE_ALPHA_PORT=3393 pnpm test:alpha.
- [x] Document planning and run the local preview on port 3392. Verify with pnpm typecheck and git diff --check.
