# Answering project questions

Status: Approved design

## Context

Planning offers a single suggestion under a blank field. Inbox suggestions require retyping. The operator needs to compare plausible answers quickly on desktop and mobile.

## Goals

- Ask one material question. Explain its impact. Offer a recommendation first and two distinct alternatives, allowing one alternative for a genuine two-way decision.
- Show the question before supporting context. Make the recommendation clear without preselecting it. Always offer a custom answer last and keep its draft when changing choices.
- Save only the chosen answer text through the existing explicit action. Keep older questions answerable without spending another call.

## Non-goals

No automatic planning, changes to approvals, manual verification, billing, or invented options for historical messages.

## Scope and implementation boundary

Enforce new planner responses in packages/core/src/alpha-plan.ts and planAlpha in packages/adapters/src/codex/alpha-planner.ts. Keep legacy reads in alphaRecordSchema. Share the answer form between AlphaPanel and ReplyForm in apps/control-plane/src/ui. Inbox options use the same recommended-first ordering. Home and Inbox links to alpha decisions continue to open the project. Only local fixtures simulate questions.
