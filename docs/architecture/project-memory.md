# Project memory and insights

Project memory has two parts with different authority. They are stored separately and reach a model under separate names.

|                    | Your decisions                 | Insights from your work                 |
| ------------------ | ------------------------------ | --------------------------------------- |
| Written by         | You                            | A model, then accepted or edited by you |
| Document key       | `memory`                       | `memory:insights`                       |
| Feature run input  | `projectMemory`                | `projectInsights`                       |
| Precedence         | Takes precedence over insights | Background notes                        |
| In delegated tasks | Yes, pinned by revision        | No                                      |

The `memory` revision is part of every milestone grant and approved plan. Generated text must never be written there, because that would invalidate approvals and blur who decided what.

## Turning insights on

Learning is off by default. Under **Project memory → Insights from your work**, choose an agent and **Turn on insights**. This records the agent and its billing method, then sends the first request. If that agent becomes unavailable or its billing changes, checks stop until you choose again. No other agent is substituted.

A check runs when there is new material. The local server looks every minute. A deployment looks every ten minutes through `/api/internal/memory/insights`. A sweep sends at most one request, and a project gets at most six automatic requests per UTC day. A failed request is not repeated for the same material. **Check now** sends one on request. The memory preview (`npm run dev:demo`) has no background sweep, so use **Check now** there.

## What a model reads

- The approved plan: summary, assumptions, exclusions and outcomes.
- Your answers to planning questions in that plan.
- The latest 20 successful feature runs: title, description, approved specification requirements and your replies to agent questions.
- Your decisions, plus existing and dismissed insights, so it can avoid repeats and spot conflicts.

Unapproved proposals, failed runs, logs, diffs and error text are never sources. Material is treated as untrusted evidence in the prompt, and the request has no tools or repository access.

## Review

A reply can only add suggestions or raise a concern. It cannot edit, accept or remove anything. Each suggestion must cite a source that was sent with that request, or it is dropped. The panel links every insight to its plan, answer or run and names the agent that wrote it. When you edit one, the original wording is kept.

- **Accept** or **Edit** makes a suggestion available to new feature runs and planning requests.
- **Dismiss** hides it and prevents the same text from being suggested again. **Restore** brings it back.

Saving a review requires the text you were shown, so a stale tab cannot overwrite a newer edit.

## Stale and conflicting facts

An accepted insight with an open concern is **held back from new runs** until you keep, edit or remove it. Concerns come from three places:

1. A cited answer differs in the current approved plan. This is detected without a model.
2. A suggestion would replace the insight. Accepting the new one retires the old one, and keeping the old one dismisses the new one.
3. A model reports that newer work or your decisions contradict it. Saving different decisions triggers this check.

Keeping an insight settles that specific concern. A later change can raise a new one.

## What a run receives

A new supervised feature run stores a snapshot of accepted insights. Later edits do not change it, and the run page lists them under **Project insights used**. The worker is told that the request, approved specification and project memory take precedence.

Delegated tasks receive no insights because approval covers the exact inputs that were reviewed. Planning receives them instead, so they can shape the plan before you approve it.

## Secrets

Material is redacted before it is sent. A suggestion or concern containing a credential or a redaction marker is discarded. Saving decisions or editing an insight is refused if the text looks like a credential. Matching covers known key formats, connection strings and named values (`packages/core/src/secrets.ts`). It cannot recognize every secret, so keep credentials out of briefs and decisions.

## Code

- `packages/core/src/project-insights.ts`: schema, limits, merge and review rules.
- `packages/adapters/src/codex/alpha-planner.ts`: `compileInsights`, the read-only request.
- `apps/control-plane/src/application/insight-sources.ts`: which records count as evidence.
- `apps/control-plane/src/application/project-insights.ts`: consent, request claims, limits and the sweep.

Deploy the control plane and worker together. An older worker rejects run input that contains `projectInsights`.
