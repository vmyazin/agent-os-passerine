# Project memory insights

Status: implemented, awaiting owner review.

## Problem

Project memory held only what the owner typed. Decisions made while planning, and requirements settled in completed runs, were lost to later feature runs.

## Outcome

A model compiles short insights from approved plans, planning answers and completed runs. The owner accepts, edits or dismisses each one. New feature runs and planning requests receive accepted insights, separate from the owner's decisions.

## Decisions

- **Separate document.** The `memory` revision pins grants and approved plans, so insights live in `memory:insights`. The versioned document store already supports this without a migration.
- **Consent once per project.** Every other model request here names its agent and billing. Background requests do the same through a recorded choice, with a daily limit and no fallback.
- **Suggestions only.** A model cannot change what a run receives. This also limits what text injected into a run description can do.
- **Hold back, never delete.** A doubtful insight stops reaching runs until the owner decides.
- **No insights in delegated tasks.** Their approval covers exact inputs. Planning receives insights before approval.
- **Successful work only.** Failed runs describe what went wrong once, not what the project decided.

## Out of scope

Reading repository code or diffs, sharing insights between projects, a CLI surface, and automatic acceptance.

Behavior is described in [project memory](../../architecture/project-memory.md).
