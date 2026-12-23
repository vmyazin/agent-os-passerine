# Local subscription clients

Use these workers only for a single owner on a trusted local machine. The control plane and worker must run as the same account. Each CLI manages the owner's sign-in. Passerine does not ask for an OAuth token. A server shared by multiple operators must leave the subscription variables unset.

See [Codex with ChatGPT](codex-subscription.md) for the sandboxed worker. The Claude Code option below uses the same feature workflow with a different way of proposing edits. Anthropic, Kimi and DeepSeek API models remain separate metered choices.

## Claude Code

1. Use a current, official [Claude Code installation](https://code.claude.com/docs/en/cli-reference). On a dedicated, unmanaged worker account run `claude auth login` and sign in with your personal Claude Pro, Max or Ultra subscription. Check `claude auth status`. Passerine accepts only the first-party Claude sign-in and refuses API keys and unrecognized account types. Do not set up custom credential helpers, managed settings, external tools or hooks on the worker account.
2. Turn off [paid usage credits](https://support.claude.com/en/articles/12429409-manage-usage-credits-for-paid-claude-plans) in Claude. The owner must keep them off. Passerine cannot read or override this setting. The [subscription allowance](https://support.claude.com/en/articles/15036540-use-the-claude-agent-sdk-with-your-claude-plan) covers print mode when signed in with a supported plan, subject to the provider's current terms.
3. In **Settings → Agents and connections**, use **Finish setup** beside Claude Code. Confirm you turned off paid credits and choose **Connect Claude Code**. This confirmation lasts until the local server restarts. Restart and confirm again when switching Claude accounts. Agent OS never changes your billing settings. See [local discovery](codex-subscription.md#local-discovery) for supported installations and how to opt in on a private development worker.
4. Choose **Set as default** only if you want Claude Code for new runs across projects. Remaining quota is unknown. Use an applied local project with the process runtime and local-direct executor. Verify the project and test command before granting a task.
5. To stop future use, update the selection and any milestone grants. Wait for existing runs to end, disable discovery, remove any explicit variables and restart. When leaving a global subscription for an API model or project defaults, confirm that future runs may incur API charges. Replaying an existing run keeps its recorded model.

For manual configuration, set `AGENTOS_CLAUDE_BIN` to the absolute path returned by `command -v claude` in the worker's ignored environment file. Set `AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED=true` only after checking step 2, then restart. This persists the confirmation across restarts. An explicit billing setting takes precedence over in-app confirmation.

## Data and verification

The official CLI receives the task, approved role instructions, source bundle contents and upstream JSON artifacts through standard input. Approve a project only if it is suitable to send to Anthropic. Large bundles may exceed model context. This mode is intended for small projects. No artifact credentials, control-plane API keys or database configuration are passed through the environment.

Each role runs in a new empty directory, with built-in tools, MCP tools, customizations, session persistence and slash commands disabled. The parent parses one JSON reply. The implementation role returns complete proposed file contents and a requested check. The parent rejects unknown commands, invalid operations, protected paths and changes outside the publication policy. A request to run a check cannot certify success. The existing verifier materializes the sealed changes and observes the authorized test command independently. Only its successful observation can produce passing evidence. Publication retains the existing policy and approval gates.

A missing CLI, incompatible response, exhausted allowance, service outage or failed review session stops the run. Check the run error, restore service or wait for quota, then retry explicitly. Passerine makes no fallback API request. Check usage with the provider. Zero recorded API cost represents the pricing profile and cannot prove that account-level credits stayed disabled. Interrupted sessions may use quota without returning token counts.

## Google clients

Google [ended personal Gemini CLI access](https://developers.googleblog.com/an-important-update-transitioning-gemini-cli-to-antigravity-cli/) on June 18, 2026. Its successor, [Antigravity CLI](https://antigravity.google/docs/cli/reference/), offers structured print output and a setting to disable additional AI credits. Its documented sign-in check establishes whether a session exists. We could not establish a reliable check that distinguishes personal subscriptions from [pay-as-you-go Cloud authentication](https://antigravity.google/docs/install/?tab=cli) or guarantees that all tools and local customizations are disabled in headless mode. Neither Google client is offered as a subscription worker.

## Offline verification

Run `pnpm --filter @agentos/adapters test src/codex src/trigger/workflow.test.ts` and `pnpm --filter @agentos/control-plane test src/application/control-plane-service.test.ts`. The sign-in probe has been checked with a local Claude Code client. Execution tests use fake CLIs. The tests use disposable files and make no live model requests.
