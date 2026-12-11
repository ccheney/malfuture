#!/bin/bash
# Install outside the checkout as ACTIONS_RUNNER_HOOK_JOB_STARTED.
# Reject other workflows and pull requests before running repository steps.
set -eu
if [[ ${GITHUB_REPOSITORY:-} != ccheney/malfuture || ${GITHUB_JOB:-} != studio ||
      ${GITHUB_WORKFLOW_REF:-} != "ccheney/malfuture/.github/workflows/desktop-release.yml@${GITHUB_REF:-}" ]]; then
  echo "This runner is reserved for MALFUTURE desktop compilation." >&2
  exit 1
fi
case "${GITHUB_EVENT_NAME:-}:${GITHUB_REF:-}" in
  push:refs/tags/v[0-9]*|workflow_dispatch:refs/heads/master) ;;
  *) echo "Only release tags and manual master builds can use this runner." >&2; exit 1 ;;
esac
