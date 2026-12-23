# CLI and browser parity

Two surfaces reach the same control plane. The CLI is for automation and
machine-readable output; the browser is for an operator making decisions.
Anything an operator does should be possible in the browser, and a
capability added to one surface without the other is a gap, not a plan.

Keep this table current when either surface changes.

| CLI                        | Browser                                              | Notes                                                                                                                                       |
| -------------------------- | ---------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `init`                     | —                                                    | Deliberate. Writes a local file; the browser has no filesystem. The setup wizard generates the same template.                               |
| `config validate`          | Editor → **Preview changes**                         | Invalid YAML is rejected with the parser's message.                                                                                         |
| `config plan`              | Project settings → **Preview changes**               | Diff against the active revision. Values under `environments[].variables` are masked — the canonical config is never returned to a session. |
| `config apply`             | **Apply configuration** after preview                | The browser uses `/api/setup/apply`. The CLI uses `/api/configuration/apply`.                                                               |
| `feature start`            | Project → **Start work**                             | Provenance is resolved from the applied revision, never typed.                                                                              |
| `feature start --base-run` | Run page → **Start a follow-up**                     | Offered on a succeeded run that recorded a published commit.                                                                                |
| `goal start`               | Project → **Start work** → Goal                      | Criteria are chosen from the project's trusted allowlist.                                                                                   |
| `goal show`                | Run page                                             | Step count, criteria, and per-criterion results.                                                                                            |
| `runs list`                | `/runs`                                              | Project filter chips.                                                                                                                       |
| `runs show`                | `/runs/[id]`                                         |                                                                                                                                             |
| `runs cancel`              | Run page → **Cancel run**                            | Two-step, because it is not reversible.                                                                                                     |
| `inbox list`               | `/inbox`                                             |                                                                                                                                             |
| `inbox reply`              | Inbox reading pane                                   |                                                                                                                                             |
| `inbox approve` / `reject` | Inbox reading pane                                   | Shows the frozen acceptance tests before the decision.                                                                                      |
| —                          | Project → **Create a backlog**                       | Browser-only so far. `POST /api/backlogs` exists for scripts.                                                                               |
| —                          | Backlog → **Pause** / **Resume**                     | Browser-only so far.                                                                                                                        |
| —                          | Backlog → **Delete**                                 | Offered only while no item has produced a run; after that the backlog is a record of work that happened.                                    |
| —                          | Project memory → **Accept** / **Edit** / **Dismiss** | Browser-only. [Insights](project-memory.md) are reviewed by an operator.                                                                    |
| `--json`                   | —                                                    | Deliberate. Machine-readable output is the CLI's contract.                                                                                  |

## Where an action lives

A run is started from the project that will own it, or from the run it
follows. A backlog is created, paused, and resumed on its project's page.
Open **Project settings → Advanced configuration** to review or edit an applied revision. Advanced setup uses the same editor to create a new project. The preview binds the selected project, submitted YAML, current revision, digest and resolved commit. Changing the input or encountering a newer revision requires a fresh preview.

## What the browser never gets

`GET /api/configuration` returns provenance to a session but withholds
`canonicalConfig`, because `environments[].variables` is a free-form string
map that may hold credentials. Project settings masks those values in
the applied revision it renders, the plan endpoint masks them on both sides
of a diff — including when a whole environment is added or removed and the
change carries the entire object — and the editor starts empty whenever values are masked. Otherwise it opens with the applied YAML if it fits the editor size limit.
