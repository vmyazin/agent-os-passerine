# Persistent development plan

## File map

- package.json:10-25, scripts/dev.sh:1-22, packages/adapters/scripts/dev.mjs:1-240 (new) and trial-postgres.mjs:1-20 control local startup.
- packages/adapters/scripts/dev-restart.mjs:1-185 (new) and .github/workflows/ci.yml:75-85 cover restart verification.
- .claude/launch.json:1-110, .env.example:1-35, README.md:5-55, AGENTS.md:35-100, CLAUDE.md:3-18 and docs/architecture/{local-setup,brief-to-alpha,supervision,codex-subscription}.md:1-45 describe the modes.

Do not modify drizzle/, application routes, production adapters, authentication or existing developer secrets.

## Tasks

- [x] Verify the Neon snapshot and rehearse the three pending migrations before applying on main. Compare the Drizzle journal and public table counts with read-only SQL.
- [x] Split package.json and scripts/dev.sh entry points and wire the local launcher in packages/adapters/scripts. Check with pnpm db:check and npm run dev.
- [x] Cover database and demo restarts with packages/adapters/scripts/dev-restart.mjs and CI. Run pnpm test:dev-restart and pnpm test:alpha.
- [x] Update the file map's docs and launch configurations. Run pnpm format:check and git diff --check.
