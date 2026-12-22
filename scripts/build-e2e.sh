#!/bin/sh
set -eu
# The build validates production auth. Keep real credentials out of the
# browser test build and pass the dummy values through Turbo only here.
exec env -i HOME="$HOME" PATH="$PATH" NEXT_TELEMETRY_DISABLED=1 \
  AGENTOS_PUBLIC_URL=https://passerine.invalid \
  AGENTOS_SESSION_SECRET="$(openssl rand -hex 32)" \
  GITHUB_CLIENT_ID=fixture GITHUB_CLIENT_SECRET=fixture GITHUB_ALLOWED_LOGIN=test-operator \
  pnpm turbo run build --env-mode=loose --force
