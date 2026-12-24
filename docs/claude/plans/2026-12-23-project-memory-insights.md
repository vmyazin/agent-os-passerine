# Plan: project memory insights

Spec: [project memory insights](../specs/2026-12-23-project-memory-insights.md)

1. Core: secret matching, insight schema, limits, merge and review rules.
2. Adapter: one read-only request with a strict reply schema, using the existing planning clients.
3. Control plane: evidence, consent, request claims, sweep, cron route and browser actions.
4. Delivery: pin accepted insights to new feature runs, pass them to planning, exclude delegated tasks.
5. Interface: review panel in Project memory and a list on the run page.
6. Tests: races, repeated charges, secrets, stale facts, conflicts and approved scopes. Then the full suites and a browser check.
