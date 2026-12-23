# Planning as a conversation

## Follow-up decision · 2026-12-23

A live review-only response failed the plan consistency check. This updates the first implementation task. In brief-only mode, request checks nested under ordered tasks, construct references locally and validate the resulting plan with the existing parser. Keep verified delivery, file access, approval and billing boundaries unchanged. Allow one explicitly authorized Codex retry from the saved test conversation.

Status: Approved design

## Context

A successful subscription request can return a question. Saving its answer used to return the operator to a draft, requiring a second decision to continue. Failures offered unrelated suggestions. The preview advertised execution stages and left its long plan hard to read or keep.

## Goals

- Send the initial brief, an answer or a revision in one explicit action. Show the receiving agent and billing before every request. Keep draft and answer saves free.
- Preserve the conversation, decisions and previous proposal during retries. Reserve one request per revision. Use the same durable state after reopening a project. Do not auto-retry or silently switch agents.
- Keep pending, unavailable and error states actionable. Show the active agent, message and elapsed time. Hide unrelated execution steps during planning.
- Make choices easy to scan and keep full text accessible. Present a short plan title, decision, layout when supplied, scope, counts, detailed checks and an export. Label review-only proposals and the preview lifetime up front.

## Non-goals

No autonomous build, automatic billing changes, new persistence service, live test charges or changes to approval and acceptance policy. An exported plan cannot grant access.

## Scope and implementation boundary

The alpha route validates each turn. The existing generateAlpha and alphaChange reservation store the new input before invoking the selected adapter. Keep alphaContext source checks and the original grant boundary. Restrict new presentation and interaction work to the alpha project panel, its question and progress controls, and related tests and styles. Never save raw provider diagnostics.
