# Codex with a local ChatGPT sign-in

Passerine can use the local Codex CLI for feature runs on a local project. The operator chooses this globally in **Settings → Agents and connections**. New feature runs record that choice in their input. Resuming the same run preserves it. A backlog retry starts a new run and uses the current setting. Runs created before this change retain the previous model lookup behavior.

See [other subscription clients](claude-subscription.md) for Claude Code setup and the Google client evaluation. Switching from a subscription to metered API access or restoring project defaults requires explicit approval. A saved selection changes future global runs. Explicit milestone grants keep their own model.

## Enable the worker

1. Use the account that runs the local control plane. Install the [Codex CLI](https://developers.openai.com/codex/cli/), run `codex login` and choose ChatGPT. Check `codex login status`. Passerine requires a recognized ChatGPT login and refuses API-key mode. See [Codex authentication](https://developers.openai.com/codex/auth/).
2. Open **Settings → Agents and connections**. The local preview detects Codex and shows **Connected** when the ChatGPT sign-in is ready. If you need to sign in, open **Connect Codex**, copy the command and run it in Terminal. Return to Settings or choose **Check again**. These checks never send a task or measure remaining quota.
3. Choose **Set as default** beside Codex to use it for new runs across projects. Skip this step to keep each project's existing choice.
4. For execution, use an applied local project with the process runtime, the local executor settings in `.env.example`, durable PostgreSQL and the normal verification and publication keys. Run `pnpm db:migrate` against the intended database before using the new backlog controls. The memory preview supports review-only planning with a connected agent. Download the proposal before restarting the server.

Selecting a worker authorizes no repository access by itself. Starting a feature sends its task and the inputs the CLI reads to OpenAI and uses the signed-in account's allowance. Use only projects approved for this. The usual specification approval and independent verification still apply. To disable future subscription work, clear the selection, drain existing work, disable discovery, clear any explicit path and restart.

## Local discovery

The single-owner memory preview started by `npm run dev:demo` checks for Codex and Claude Code in `~/.local/bin`, `/opt/homebrew/bin`, `/usr/local/bin` and `/usr/bin`. It ignores the project's executable search path. Run `AGENTOS_LOCAL_SUBSCRIPTIONS=0 npm run dev:demo` to disable discovery. The preview keeps settings in memory until restart.

For a private local worker running Next.js in development, set `AGENTOS_LOCAL_SUBSCRIPTIONS=1` and use a loopback public URL and listener. Leave discovery off on shared servers. Production ignores the flag. Explicit absolute paths take precedence. For other locations set `AGENTOS_CODEX_BIN` to the result of `command -v codex` in the worker's ignored environment file and restart the control plane. Use a trusted installation.

## What runs

The local process provider materializes the pinned source bundle in a disposable directory. It starts a separate [non-interactive session](https://developers.openai.com/codex/noninteractive/) for each requested agent role. The parent process holds artifact credentials. The child gets an allowlist of environment names and uses its own CLI login. Use a dedicated worker account to isolate machine-level instructions and installed tools.

- The CLI uses a [restricted permissions profile](https://developers.openai.com/codex/permissions) with sandbox network access disabled. Only implementation can write under `repo/`. The worker limits project instruction discovery to the session directory so a nested session won’t try to read the enclosing checkout. The resolved Codex and Node binaries can be read. On macOS Node also needs read access to `/System/Library/OpenSSL/openssl.cnf` to run tests. If an approved test command starts with `npm` or `pnpm`, an implementation session can also read that installation and Corepack’s cache. Passerine uses the copy beside the server’s Node, which is the same copy the setup check runs. Both locations are read-only and the network stays off, so the session cannot install a project’s dependencies. External services and tools outside the profile may be unavailable.
- The parent validates the role response. For implementation it reads only the reported files from disk, compares each with the pinned bundle and checks paths, file types, size limits, project policy and the test command key. Unlisted files never enter the change set. The operator-approved acceptance tests are sealed separately. The trusted verifier re-runs the configured command against the proposed changes. Only the existing publisher can publish.
- If the agent reports that it cannot finish, the run shows its reason. Passerine removes recognized secrets, hidden characters and session paths, then limits the text to 600 characters. The reason is the agent’s own account, not a verified result.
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
