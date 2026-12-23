#!/bin/sh
set -eu
# Keep the preview independent of ignored credentials from another checkout.
mkdir -p .turbo/preview-workspaces
export AGENTOS_LOCAL_WORKSPACES_ROOT="$(cd .turbo/preview-workspaces && pwd -P)"
export AGENTOS_TRUSTED_TEST_COMMANDS_JSON='{"node --test":{"executable":"node","arguments":["--test"]}}'
port="${PASSERINE_DEV_PORT:-3271}"
export AGENTOS_PUBLIC_URL="http://localhost:$port" AGENTOS_REPOSITORY=memory
export AGENTOS_SESSION_SECRET="$(openssl rand -hex 32)" AGENTOS_E2E_SEED=enabled
export DATABASE_URL='' AGENTOS_CLI_TOKEN='' ANTHROPIC_API_KEY='' KIMI_API_KEY='' DEEPSEEK_API_KEY=''
export AGENTOS_CODEX_BIN="${AGENTOS_CODEX_BIN:-}" AGENTOS_CLAUDE_BIN=''
cd apps/control-plane
exec ./node_modules/.bin/next dev --hostname localhost --port "$port"
