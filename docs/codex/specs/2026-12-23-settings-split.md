# Settings and configuration review

Status: Approved design

## Context

Project links land on three unrelated global controls. The current editor overflows the toolbar, allows unreviewed changes and can silently target another project.

## Goals

- Keep Home, Projects, Runs and Inbox in primary navigation. Place Settings by the account controls. Combine the default agent, billing and provider connections. Keep the timezone personal.
- Open project settings from the project with the effective agent, repository, test commands, permissions and limits visible. Keep redacted source, digest, revision and editing under Advanced configuration.
- Share one editor with Advanced setup. Require a preview bound to the intended project, exact input and current revision. Reject mismatches, no-ops and stale previews. Preserve separate new-project setup and explicit re-pinning when the branch moves.
- Support bookmarked configuration links and desktop and mobile layouts.

## Non-goals

No change to model execution, permission policy, secret storage, guided baseline consent, CLI configuration apply or persistence.

## Scope and implementation boundary

Use AppRailNav, the settings and project routes, advanced setup, their settings components and globals.css. Change only the browser plan/apply contract and its service preview logic. Keep existing server redaction and apply concurrency checks. Use disposable local projects for tests.
