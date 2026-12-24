## Agent instruction file: router, not encyclopedia

- Keep this file short. It holds (a) a one-paragraph architecture map — a table of
  packages → domain → role, and where state lives, (b) the session workflow, (c) how
  to run locally. Everything deeper goes in `docs/<topic>.md`.
- Maintain an **auto-load routing** section: task type → which doc/skill to read
  _first_. Example: "UI consistency scan → run the `ui-consistency` skill, and first
  read `docs/ui-consistency-seeds.md`." The agent should not discover context by
  grepping; the route tells it what to load.
- Mirror the file for other tools (`AGENTS.md`), and treat it as living: update it
  when a new component pattern, workflow, or convention is established — not at the
  end of the project.
- Write rules **with their rationale inline**. "Use X" gets ignored under pressure;
  "Use X because Y fails when Z" survives. Same for config: comment _why_ the deploy
  order is app → content → mcp, not just that it is.

## Repository wiki (generated, `.qoder/repowiki/`)

A generated reference covering the whole repo, checked in so an agent can read it
without running the generator:

- `.qoder/repowiki/en/content/` — prose by topic: Core Concepts, Data Models,
  Workflow Engine, Control Plane API, CLI Reference, Security Model, Integrations,
  Testing Strategy. Start at `Project Overview.md`.
- `.qoder/repowiki/knowledge/en/` — per-module `overview.md`, `architecture_design.md`,
  `tech_stack.md`, `coding_conventions.md`, indexed by `_index.yaml`.

**Route:** need to orient in an unfamiliar subsystem → read its wiki page first, then
open the code it names. Skip it for a change you already know the file for; it is
background, not a step.

**The code wins every disagreement.** This is generated from a snapshot and drifts as
soon as anything lands — for example, it predates the goal-run UI and the local
reconciliation loop. Treat a wiki claim as a hint to verify, never as evidence: cite
the file, not the wiki. Never hand-edit it either, since the next generation silently
discards the edit; fix the code or the doc it was generated from and regenerate.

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

## Session workflow (worktree → smoke-test → ship → wipe)

Assume several agent sessions run against this repo in parallel. The main checkout
must stay clean — never accumulate uncommitted work there.

1. **Start every task by asking about creating/using a worktree:** `git worktree add .worktrees/<task-slug> -b <branch> <main-branch>`.
   All edits, typechecks, tests, and dev servers happen inside it. The path matters:
   `.worktrees/` is the entry in `.gitignore`, so any other location makes the main
   checkout dirty and trips rule 6 for the next session.
2. **Pick non-default ports** so parallel sessions don't collide. Keep a registry of
   run configurations (`.claude/launch.json` or equivalent) with a named entry per
   scenario, including the worktree ports.
3. **Smoke-test before shipping.** Then **hand the user the localhost link to the
   affected page** and get an explicit go-ahead. A push to `<main-branch>`
   auto-deploys, so treat this as a hard gate: never ship a UI or behavior change you
   only typechecked. Docs-only changes have nothing to run — say so and skip.
4. **Ship after sign-off:** `git fetch && git rebase origin/<main-branch>` (it moves
   often), then push.
5. **Then stop the servers and remove the worktree.** Don't end a session with work
   uncommitted or unpushed.
6. **If `git status` in the main checkout is dirty, that's another session mid-task.**
   Leave those hunks alone.

If a fresh worktree lacks `node_modules` or gitignored dev vars, document the exact
commands to wire it up — an agent should not have to rediscover them. For this repo,
from inside the new worktree:

```sh
CI=true pnpm install --frozen-lockfile   # see below; CI=true skips the no-TTY purge prompt
pnpm turbo run build --filter=@agentos/core --filter=@agentos/adapters  # app imports dist/, not src/
# Only for an intentional Neon session. Omit these two lines for private local PostgreSQL.
cp ../../.env.local .env.local           # gitignored dev keys
ln -s ../../.env.local apps/control-plane/.env.local  # Next only reads env from the app dir
cp ../../apps/control-plane/next-env.d.ts apps/control-plane/  # gitignored; tsc needs it
```

**Install, don't symlink.** Symlinking the main checkout's `node_modules` into a
worktree looks cheaper and does not work: Turbopack resolves the link, sees a target
above the project root, and fails every import with `Symlink ... points out of the
filesystem root`. `pnpm install` in the worktree hardlinks from the shared store, so a
second checkout costs seconds and almost no disk. Running `pnpm` _through_ those
symlinks is worse — it decides `node_modules` is corrupt and tries to purge a directory
the main checkout is using.

Turbo's build cache is shared across worktrees, so the package build above is normally
a cache hit.

**Dev server:** run `PASSERINE_DEV_PORT=<port> npm run dev` from the worktree root so the database check runs and local sign-in stays on this port. With no database configuration, set a dedicated `PASSERINE_DEV_DIR` per concurrent server because PostgreSQL owns the cluster until shutdown. Use `npm run dev:demo` for sample data. Both commands launch Next directly after building the adapters.

## Local development must be full-fidelity and credential-free

- `npm run dev` (one command) must bring up the whole system with local emulation of
  every backing service. No cloud account, no login, no shared staging environment.
- **Zero-seed bootstrap:** schema creation runs on first request, so a wiped local
  state still works. Document how to create the first record via `curl` for anything
  that can't bootstrap itself.
- **Auth bypass, tightly gated:** honor a dev identity var from a gitignored
  `.dev.vars` (checked-in `.dev.vars.example`), gated on a signal that _cannot_ be
  present in production. Document the failed alternatives — e.g. a `Host ===
localhost` check does not work under a dev proxy that serves the production Host, so
  gate on an origin var pointing at localhost instead. Never set the bypass var as a
  production secret.
- **Give production-only routing a local equivalent.** If a dimension lives in the
  hostname in prod (tenant subdomains), accept it as a query param locally, pin it in
  a cookie so subsequent links stay scoped, and gate that on the same localhost
  signal. Make in-page links respect it so nothing bounces the agent to production
  mid-test.
- Document the local _divergences_ explicitly: which services aren't shared between
  processes, which auth paths have no bypass, and which features need a real key.

## Spec → plan → execute

For anything beyond a small edit, write two documents under `docs/<agent>/`, named
`YYYY-MM-DD-<slug>`:

- **Spec** (`specs/`): Context, Goals, **Non-goals**, and an explicit _scope and
  implementation boundary_ naming which function/file the change lives inside and what
  it must not touch. Mark it `Status: Approved design` and treat it as the acceptance
  source.
- **Plan** (`plans/`): a **File map** with `path:line-range` targets and a literal
  "do not modify" list, then tasks broken into `- [ ]` checkbox steps, each naming the
  files it creates/modifies and the command that verifies it.
- Amend rather than rewrite: when a decision is superseded, add a dated **Follow-up
  decision** note at the top saying which task it overrides. The plan is a record, not
  just a queue.

## Repo-specific overlays for generic skills

When a generic skill or checklist would otherwise re-derive the same conclusions:

- Keep a **seeds file** that states the scan roots, the repo's canonical patterns
  (with the reference implementation's file and symbol), and a **baseline list of
  things already extracted** — with the instruction: _do not propose re-creating
  anything listed here._
- Prefer executable seeds: put the actual `rg` commands in the doc, each with a
  comment explaining what a hit means. The agent runs the query instead of inventing
  one.

## Gates as decision checklists with a bias to "no"

For any recurring judgment call where an agent's default is to over-produce, encode an
ordered checklist where **one "no" ends it**, plus a hard cap. Example, for whether a
changelog entry gets a screenshot: can you name the URL and the element? does the
picture carry something the sentence can't? is it visible at rest? does the seeded demo
data show it honestly? — plus "at most one or two per batch" and "never ship the same
screen twice."

**Never generate demo artifacts from production data.** Screenshots and samples come
from a checked-in seed script against a local server. If showing a change would require
inventing fake people or orgs beyond the seed, skip it.

## Shipping safety

- Path-filter deploy triggers so doc/marketing pushes don't redeploy, and comment
  which paths are bundled at build time and therefore _must_ trigger one.
- Use a non-cancelling concurrency group — let an in-flight deploy finish rather than
  killing it mid-upload.
- Comment any ordering dependency between deploy steps at the step itself.

## Commits

- Provide a concise commit message after modifying code; don't commit unless asked.
- For a follow-up request, offer two messages: one covering all changes, one covering
  only the last request.
- No agent attribution or "Generated with …" signature in commit messages.

<!-- TRIGGER.DEV SKILLS START -->

## Trigger.dev agent skills

This project has Trigger.dev agent skills installed in `.agents/skills/`. Before writing or changing Trigger.dev code (background tasks, scheduled tasks, realtime, or chat.agent AI agents), load the most relevant skill: `trigger-authoring-chat-agent`.
<!-- TRIGGER.DEV SKILLS END -->
