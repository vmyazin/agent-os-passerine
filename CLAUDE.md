Refer to AGENTS.md for the agent instructions.

## Auto-load routing

- Codex subscription setup or worker behavior → read
  `docs/architecture/codex-subscription.md` first because sign-in, quota and local execution have separate checks.
- Product direction or delegated execution → start with `docs/roadmap.md` and its
  phase spec, because historical workflow docs describe older executors.

- Project import, repository trust, source identity, or commit browsing → first
  read `docs/architecture/project-sources.md`, because the import registry grants
  inspection only and must not be mistaken for runtime or publication authority.
- Operator preferences, timezone selection, or UI timestamp formatting → first
  read `docs/codex/specs/2026-08-27-user-timezone-preference.md`, because these
  settings are user-scoped database records and must not leak into project YAML.
