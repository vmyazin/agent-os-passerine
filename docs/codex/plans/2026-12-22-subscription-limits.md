# Subscription limit implementation

## File map

- `packages/core/src/config.ts:126-133`, `alpha-plan.ts:149-208` and `delegation.ts:41-250` for validated policy and grants.
- `apps/control-plane/src/application/local-setup.ts:20-36`, `local-setup-config.ts:10-85`, `control-plane-service.ts:2490-2568,2980-3146` and `alpha-*.ts:1-160` for setup, task identity, proposals and approval.
- `apps/control-plane/src/ui/local-setup.tsx:170-385`, `milestone.tsx:100-265`, `alpha-plan.tsx:135-323` and `app/projects/[id]/page.tsx:60-186` for operator controls.
- `packages/adapters/src/trigger/workflow.ts:1490-2280,2350-2620`, `production-handler.ts:1106-1126` and checkpoint stores for admission, time and retries.

**Do not modify** historical migrations, the generated wiki, the main checkout, remote data, provider credentials or the original demo server.

## Steps

- [x] Test and implement validated subscription limits alongside existing metered settings. Run `pnpm --filter @agentos/core test` and local setup tests.
- [x] Update grants, alpha approval and project controls. Check `pnpm typecheck` and control-plane tests.
- [x] Exercise worker limits, concurrency, retries and metered regression cases. Run adapter and isolated PostgreSQL tests.
- [x] Verify both modes with synthetic workers in the browser, then launch the signed-in CLI server on a separate port with private local storage. Check authentication and setup without running a charged request.
