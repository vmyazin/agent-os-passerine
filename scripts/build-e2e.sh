#!/bin/sh
set -eu
# The build validates production auth. Keep real credentials out of the
# browser test build and pass the dummy values through Turbo only here.
# Keep the runner's store location. Losing PNPM_HOME makes pnpm treat
# the existing install as foreign and attempt an interactive reinstall.
exec env -i HOME="$HOME" PATH="$PATH" CI=true NEXT_TELEMETRY_DISABLED=1 \
  ${PNPM_HOME:+"PNPM_HOME=$PNPM_HOME"} \
  AGENTOS_PUBLIC_URL=https://passerine.invalid \
  AGENTOS_SESSION_SECRET="$(openssl rand -hex 32)" \
  GITHUB_CLIENT_ID=fixture GITHUB_CLIENT_SECRET=fixture GITHUB_ALLOWED_LOGIN=test-operator \
  ./node_modules/.bin/turbo run build --env-mode=loose --force
