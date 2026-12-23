#!/bin/sh
set -eu
echo "Passerine demo uses memory. Restarting clears the sample and settings."
# Keep the preview independent of ignored credentials from another checkout.
mkdir -p .turbo/preview-workspaces
export AGENTOS_LOCAL_STATE_DIR=''
export AGENTOS_LOCAL_WORKSPACES_ROOT="$(cd .turbo/preview-workspaces && pwd -P)"
export AGENTOS_TRUSTED_TEST_COMMANDS_JSON='{"node --test":{"executable":"node","arguments":["--test"]}}'
port="${PASSERINE_DEV_PORT:-3271}"
# Cookies span ports. Use a separate loopback host to keep a parallel
# preview from replacing the session of an existing localhost server.
host=localhost
if [ "${PASSERINE_DEV_HOST:-}" = 127.0.0.1 ]; then host=127.0.0.1; fi
export AGENTOS_PUBLIC_URL="http://$host:$port" AGENTOS_REPOSITORY=memory
export AGENTOS_SESSION_SECRET="$(openssl rand -hex 32)" AGENTOS_E2E_SEED=enabled
# Keys added in Settings live only as long as this memory server.
export AGENTOS_SECRET_KEY="$(node -p "require('node:crypto').randomBytes(32).toString('base64url')")"
export DATABASE_URL='' AGENTOS_CLI_TOKEN='' ANTHROPIC_API_KEY='' KIMI_API_KEY='' DEEPSEEK_API_KEY=''
# Only this loopback preview opts in by default. Keep billing consent explicit.
export AGENTOS_LOCAL_SUBSCRIPTIONS="${AGENTOS_LOCAL_SUBSCRIPTIONS:-1}"
export AGENTOS_CODEX_BIN="${AGENTOS_CODEX_BIN:-}" AGENTOS_CLAUDE_BIN="${AGENTOS_CLAUDE_BIN:-}"
export AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED="${AGENTOS_CLAUDE_USAGE_CREDITS_DISABLED:-}"
cd apps/control-plane
exec ./node_modules/.bin/next dev --hostname "$host" --port "$port"
