Refer to AGENTS.md for the agent instructions.

## Auto-load routing

- Development storage or restart tests → read `docs/architecture/local-setup.md` first because `npm run dev` resumes persistent work and `npm run dev:demo` isolates samples in memory.

- Briefs, alpha approvals or final journey checks → read `docs/architecture/brief-to-alpha.md` first because planning consent, execution and acceptance are separate decisions.

- Local project onboarding or baseline checks → read `docs/architecture/local-setup.md` first because import and execution have separate permissions.
- Milestones, feedback and browser previews → read `docs/architecture/supervision.md` first because capture and host execution have different trust boundaries.
- Claude Code or Google client support → read `docs/architecture/claude-subscription.md` first because an active login cannot establish billing policy by itself.
- Codex subscription setup or worker behavior → read
  `docs/architecture/codex-subscription.md` first because sign-in, quota and local execution have separate checks.
- Project memory, model-derived insights or what a run remembers → read `docs/architecture/project-memory.md` first because owner decisions pin approvals and generated text must stay separate.
- Product direction or delegated execution → start with `docs/roadmap.md` and its
  phase spec, because historical workflow docs describe older executors.

- Project import, repository briefs, source identity, or commit browsing → first
  read `docs/architecture/project-sources.md` because sharing excerpts with a model,
  running code and publishing each require authority beyond inspection.
- Operator preferences, timezone selection, or UI timestamp formatting → first
  read `docs/codex/specs/2026-08-27-user-timezone-preference.md`, because these
  settings are user-scoped database records and must not leak into project YAML.
