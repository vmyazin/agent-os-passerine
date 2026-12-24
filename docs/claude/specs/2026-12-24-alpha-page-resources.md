# Alpha page resources

Status: Approved design

## Context

The first real repository trial spent four agent requests on a page that final verification always refused, because it loads a stylesheet library and scripts from other hosts. Import, planning and approval never applied that rule, and the failure message named the wrong causes.

The owner chose on 2026-12-24 to accept files from other hosts with a notice and to refuse pages that need their own script or stylesheet files. Treating the project's own images like files from other hosts is a proposal the owner has not confirmed separately.

## Goals

- Apply one rule when a brief is drafted from a local repository, when a plan is requested, when a plan is prepared or approved, and at final verification.
- Refuse before an agent request is sent, and name the reason.
- Tell the owner before planning and before approval which kinds of file will not load.
- Name the failed step when verification stops, without paths, page content or raw errors.

## Non-goals

Multi-file delivery, the repository test requirement, the brief excerpt size, planner check selection, and any change to the sandbox, content security policy or network blocking.

## Scope and implementation boundary

`apps/control-plane/src/local-system/page-resources.ts` owns the rule. `alphaContext`, `extractRepositoryBrief` and `revisionHtml` call it. `verifyAlpha` also calls it before the baseline and reports the failed step. The project page shows the notice. `scripts/preview-context.mjs`, `alpha-app.ts` and `feature-preview.ts` must not change.

Only local repositories are inspected, because an alpha cannot be delivered from a GitHub import without a local workspace.
