# Add project from Projects and Home

Status: Approved design

## Context

Project setup is a step in adding a project. It currently competes with Projects in the sidebar and with a separate import action.

## Goals

Offer one **+ Add project** link on Projects and on Home when no projects exist. The chooser offers **Start from scratch** and **Import existing project**. Keep Projects selected during setup. Support narrow screens and keyboard navigation.

## Non-goals

No automatic planning or execution, new storage, changes to repository trust, or removal of advanced setup.

## Scope and implementation boundary

Limit changes to navigation, Home, Projects, the existing setup route and UI components, their styles, tests and onboarding documentation. Reuse the import dialog for GitHub and local repositories. Keep the existing local create and review endpoints, explicit baseline approval and all deep links.
