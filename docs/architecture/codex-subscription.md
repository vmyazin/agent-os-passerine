# Codex with a local ChatGPT sign-in

Passerine can use the local Codex CLI for feature runs on a local project. The operator chooses this globally in **Settings → Agents and connections**. New feature runs record that choice in their input. Resuming the same run preserves it. A backlog retry starts a new run and uses the current setting. Runs created before this change retain the previous model lookup behavior.

See [other subscription clients](claude-subscription.md) for Claude Code setup and the Google client evaluation. Switching from a subscription to metered API access or restoring project defaults requires explicit approval. A saved selection changes future global runs. Explicit milestone grants keep their own model.

## Enable the worker

1. Use the account that runs the local control plane. Install the [Codex CLI](https://developers.openai.com/codex/cli/), run `codex login` and choose ChatGPT. Check `codex login status`. Passerine requires a recognized ChatGPT login and refuses API-key mode. See [Codex authentication](https://developers.openai.com/codex/auth/).
2. Put the absolute executable path from `command -v codex` in the worker's ignored environment file as `AGENTOS_CODEX_BIN`. Use a trusted installation. Restart the control plane. The real CLI trial used the native macOS binary at version 0.177.1.
3. In **Settings**, select **Codex · ChatGPT subscription** and save. Only the sign-in probe runs when opening this page. It cannot measure remaining quota. If the option is disabled, check the executable path and sign-in under the worker account.
4. For execution, use an applied local project with the process runtime, the local executor settings in `.env.example`, durable PostgreSQL and the normal verification and publication keys. Run `pnpm db:migrate` against the intended database before using the new backlog controls. The memory preview supports editing and inspecting seeded data only.

Selecting a worker authorizes no repository access by itself. Starting a feature sends its task and the inputs the CLI reads to OpenAI and uses the signed-in account's allowance. Use only projects approved for this. The usual specification approval and independent verification still apply. To disable future subscription work, clear the selection, drain existing work, remove the variable and restart.

## What runs

The local process provider materializes the pinned source bundle in a disposable directory. It starts a separate [non-interactive session](https://developers.openai.com/codex/noninteractive/) for each requested agent role. The parent process holds artifact credentials. The child gets an allowlist of environment names and uses its own CLI login. Use a dedicated worker account to isolate machine-level instructions and installed tools.

- The CLI uses a [restricted permissions profile](https://developers.openai.com/codex/permissions) with sandbox network access disabled. Only implementation can write under `repo/`. The resolved Codex and Node binaries can be read. Package installation, external services and tools outside the profile may be unavailable.
- The parent validates the role response. For implementation it reads only the reported files from disk, compares each with the pinned bundle and checks paths, file types, size limits, project policy and the test command key. Unlisted files never enter the change set. The operator-approved acceptance tests are sealed separately. The trusted verifier re-runs the configured command against the proposed changes. Only the existing publisher can publish.
- Missing sign-in, unavailable quota, malformed output and failed sessions stop the step without another provider. An unsuccessful Codex review session also blocks publication. Review findings themselves follow the existing advisory policy. After resolving the cause, retry the failed item or explicitly skip it. Prior run links remain available.
- The worker caps a session at the shorter of its configured deadline and 15 minutes. It kills the process group on cancellation or timeout on macOS and Linux. Individual role sessions are ephemeral. Recovery uses workflow checkpoints and queue claims.
- The CLI selects its default model. Passerine records usage from completed turns and charges zero API microdollars for that profile. The project’s [subscription limits](local-setup.md#limits-by-agent) bound task starts, attempts and time. They cannot measure provider quota. Failed or interrupted invocations can consume quota without returning usage.

## Verification

Run `pnpm --filter @agentos/adapters test src/codex src/local-direct src/trigger` for credential-free tests. The following command is separately opt-in and consumes real quota. It uses a disposable greeting file with an in-memory artifact writer and no remote or publication step.

```sh
pnpm turbo run build --filter=@agentos/adapters
AGENTOS_CODEX_BIN="$(command -v codex)" AGENTOS_LIVE_TESTS=1 node packages/adapters/scripts/codex-smoke.mjs
```

The 2026-12-21 synthetic implementation trial passed after resolving the executable symlink used by the macOS sandbox helper. The CLI reported 48,424 input tokens and 207 output tokens. The trial checked the exact change and the reported test evidence. Additional CLI restrictions and project-specific command and path checks were exercised offline afterward. The subsequent [six-task trial](../codex/phase-one-trial.md) completed on three disposable Git repositories.
