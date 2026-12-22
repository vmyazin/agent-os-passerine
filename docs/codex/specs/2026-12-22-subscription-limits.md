# Limits by billing model

Status: Approved design

## Context

Setup exposes task and daily dollar budgets even for ChatGPT and Claude subscriptions. The old alpha approval multiplies those figures and can reject a three-task proposal. Session admission also reserves a nominal dollar amount before invoking a signed-in client.

## Goals

Use the authenticated provider to determine billing mode. Show subscriptions with connection state, unknown provider quota and no automatic paid fallback. Let an operator bound daily tasks, attempts per task and runtime under advanced controls. Persist and enforce these settings, including across restart and retries. Keep tighter delegation, expiry and chain rules. Preserve metered reservations and project and deployment caps.

## Non-goals

No quota estimation, API billing changes, automatic paid fallback, automatic repair or live model invocation as part of setup. No change to the owner's remote database or the demo.

## Scope and implementation boundary

Guided setup, project summaries, grants and alpha approval live under `apps/control-plane`. Validate limits in `packages/core` and enforce them in the resolved feature workflow under `packages/adapters/src/trigger`. Keep the per-project lease and orphan cleanup for every session. Only recognized subscription roles qualify. Existing configurations continue to parse. Approval waits do not consume execution time. Planning calls retain separate consent.
