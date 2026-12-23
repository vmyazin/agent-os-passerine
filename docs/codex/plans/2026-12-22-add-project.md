# Add project implementation plan

**Follow-up decision, 2026-12-22.** Step 2 also moves the existing hydration check from `src/ui/milestone.tsx:9-16` into `src/ui/use-client-ready.ts`. A browser test exposed a lost click before the chooser was interactive. Both buttons now use this check.

## File map

- `apps/control-plane/src/ui/app-rail-nav.tsx:14-50`, `apps/control-plane/app/projects/page.tsx:1-49`, `apps/control-plane/app/page.tsx:97-129` and a shared Add project link.
- `apps/control-plane/app/setup/page.tsx:1-18`, `apps/control-plane/src/ui/setup-wizard.tsx:119-130`, `local-setup.tsx:24-131,467-570`, `import-project-dialog.tsx:34-43,163-180` and `app/globals.css:1327-1405,2509-2513,2847`.
- `tests/e2e/scaffold.spec.ts:53-70,176-200,264-268`, `tests/e2e/supervision.spec.ts:148-151`, `packages/adapters/scripts/alpha-browser.mjs:228-231,410-425,490-492` and `src/ui/local-setup.test.tsx:8-15`.

**Do not modify** execution, trust, authorization, provider code, the database schema or user projects.

## Steps

- [x] Cover both entry points and choices in the UI tests above. Verify with `pnpm --filter @agentos/control-plane exec vitest run src/ui/local-setup.test.tsx`.
- [x] Implement navigation and the chooser in the mapped components. Update `README.md` and `docs/architecture/local-setup.md`. Run `pnpm typecheck`, `pnpm lint` and `pnpm format:check`.
- [x] Run `pnpm test:e2e` and `pnpm test:alpha` with synthetic data, inspect phone and desktop layouts and verify `curl -fsS http://localhost:3294/api/health` on the local server.
