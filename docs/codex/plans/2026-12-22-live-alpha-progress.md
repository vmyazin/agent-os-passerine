# Immediate start and live progress plan

## File map

- `apps/control-plane/app/api/alpha/route.ts:102-105`, `src/application/alpha-activation.ts:20-60` and `src/application/control-plane-service.ts:2815-2936` for scoped first dispatch.
- `apps/control-plane/app/page.tsx:28-244`, `app/projects/[id]/page.tsx:62-126`, `src/ui/alpha-plan.tsx:76-351`, `src/ui/delivery-review.tsx:45-63` and `app/globals.css:2822-end` for shared live status and automatic refresh. Add the progress view model and component in `src/ui`.
- `packages/adapters/scripts/alpha-browser.mjs:90-310` and control-plane unit tests for activation, status and browser assertions.

**Do not modify** the worker, migrations, subscription policy, remote storage, user's project files or the original demo.

## Steps

- [x] Exercise scoped and concurrent claims in `control-plane-service.test.ts` and implement the approval path. Run the service and alpha suites with Vitest.
- [x] Test progress states, then integrate both pages and the shared component. Run `pnpm test`, `pnpm typecheck`, `pnpm lint` and `pnpm format:check`.
- [x] Exercise the real approval route without a scheduler tick, with synthetic providers. Run `pnpm test:alpha` and `pnpm test:e2e` on the isolated server copy.
- [x] Preserve local records, restart the signed-in server, and verify both pages and executor availability without submitting another brief.
