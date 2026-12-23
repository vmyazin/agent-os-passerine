# Connect local subscriptions

Status: Approved design

## Context

Settings hides subscriptions in a second selector and asks for paths even on a machine with both clients installed. Claude Code rejects global flags after the auth subcommand.

## Goals

- Show Codex and Claude Code first. Recognize existing local sign-ins, give a specific next step and let the operator recheck without restarting.
- Keep connection separate from choosing a default. Offer one action to make a connected agent the default. Retain explicit approval before leaving a subscription for potentially metered usage.
- Require a supported Claude account and the owner's explicit confirmation of disabled paid credits. Explain its lifetime. Keep API keys secondary.

## Non-goals

No account or billing changes, token collection, automatic installation, model requests, project grants, schema changes or new execution paths.

## Scope and implementation boundary

Limit discovery to an explicitly enabled, single-owner loopback development server. Use fixed installation locations and honor explicit worker paths. Share resolved settings between the control plane, planner and local dispatcher. Only an authenticated same-origin mutation can record a local credit confirmation. Keep the existing environment contract elsewhere. Change only the auth argument order in the Claude adapter and update its fixtures. Keep model selection through updateRunModel and preserve authorization, isolation and quota checks.
