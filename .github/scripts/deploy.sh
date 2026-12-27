#!/usr/bin/env bash
# Builds one project at Vercel and lets it answer at its address. See docs/deployment.md.
# Usage: TARGET=preview|production VERCEL_TOKEN=… VERCEL_ORG_ID=… VERCEL_PROJECT_ID=… deploy.sh https://its.address
set -euo pipefail

address=${1:?Which address?}
: "${TARGET:?}" "${VERCEL_TOKEN:?}" "${VERCEL_ORG_ID:?}" "${VERCEL_PROJECT_ID:?}" "${GITHUB_SHA:?}"
vercel() { pnpm dlx vercel@69.10.0 "$@"; }

# Vercel only knows the commit by itself when it is the one that watches the repository.
options=(--yes --env "IUNO_RELEASE=$GITHUB_SHA" --build-env "IUNO_RELEASE=$GITHUB_SHA")
if [ "$TARGET" = production ]; then options+=(--prod); fi
output=$(vercel deploy "${options[@]}")
echo "$output"

# A production build takes over the address by itself. A preview has another address each time, and Iuno
# and QStash have to find it at the same one.
if [ "$TARGET" = preview ]; then
  deployment=$(grep -Eom1 'https://[a-z0-9-]+\.vercel\.app' <<<"$output")
  vercel alias set "$deployment" "${address#https://}"
fi
