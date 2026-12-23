# Generate proposals with the selected agent

Status: Approved design

## Context

The project panel asks every owner to authorize Codex, including owners using Claude. The development preview blocks planning without a production worker.

## Goals

- The named generation button authorizes one request for the saved revision, provider, billing method and disclosed inputs. Preserve separate draft, approval and acceptance actions.
- Respect the global override or the exact configured agent. Let the operator explicitly choose an available agent for a brief when neither is set. Include metered catalog models with visible billing, no automatic retry and no fallback.
- Allow useful questions and plans without execution setup. Brief-only planning uses the brief, answers, project memory and any previous scope and change request. Never read repository files or run commands in this mode.
- Keep full source verification and approval for configured subscription projects. A brief-only proposal cannot become a grant.

## Non-goals

No unrequested live model calls, paid execution grants, persistent preview state, automatic approvals, database migrations or permission to run project code from an import.

## Scope and implementation boundary

Resolve the planning choice in the control plane and verify it before reserving a request. Use existing isolated Codex and Claude clients, model credentials and Messages transport in the planner. Keep one structured reply schema. Record the actual planner and separate brief-only records from executable snapshots. Preserve runtime, project trust, grant validation and verification boundaries.
