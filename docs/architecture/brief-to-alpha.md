# From a brief to a verified alpha

Open a project or use the shortcut on the [local access review](local-setup.md) screen. Select **Plan from a brief** and describe the outcome, who needs it and what to leave out. For example, ask for a one-session invoice tracker for a freelancer who needs to see what is unpaid. Exclude PDF export and online payments.

The project and Home show live progress from the saved brief through planning, approval, building and verification. Submitting an action gives immediate feedback on the project. Visible pages refresh about every four seconds during work. Home also listens for changes in other tabs. Open **View run activity** for individual steps. The full approved scope stays under **Approved plan and requirements**.

Approval dispatches the first task immediately after authorization. The periodic sweep still handles interrupted starts, later tasks and final verification. Waiting for a check does not mean a model is running.

## Decisions you control

1. Enter a brief or choose [**Import and draft brief**](project-sources.md#optional-repository-brief) for an existing repository. The project opens while the selected agent reads excerpts from committed docs and code. Review the saved draft, expand the source list to see which files were used, and add the change you want. **Save draft** stores edits without calling the agent.
2. **Generate proposal** names the agent, saves the brief and sends one read-only request. The default in Settings takes precedence over the project's model. If neither is set, choose a connected agent next to the brief. Use [Codex through ChatGPT](codex-subscription.md), [Claude Code](claude-subscription.md), or explicitly select a metered model. Metered requests incur token charges. An unavailable agent blocks the request. There is no automatic fallback or retry. If asked a question, choose an option or write your own answer. **Continue** saves your answer and sends one more request to the named agent. **Save for later** records your answer without calling the agent. Reopen the project to see elapsed time or the reply. If a request fails, the saved conversation remains. A retry uses another request and can incur charges.
3. Review the summary and your decisions. Expand a milestone to see outcomes, samples and **Test steps**. The ordered tasks list dependencies and required text. **Project brief and planning details** shows the conversation and reported usage. **Revise plan** sends changes with the previous proposal. Editing a decision updates that answer when you send the revision. Either action requires another planning request.
4. Select **Continue to build**. If needed, connect a subscription and allow a sandboxed check of the committed revision. Inspect the branch, command, agent, editable file, daily capacity and expiry. **Approve and start** authorizes that exact revision. The approval window ends 24 hours after preparation or verified planning. A task gets one attempt. Subscription quota is unknown and a failure stops work. Follow progress here and use **Pause and withdraw approval** to stop future work. The running process may finish and the workflow checks permission again before publication.
5. **Needs your test** means a check requires human observation. Choose **Run app** on the project page to try the delivered revision in place. Try the sample and record what happened. A failed or incomplete check prevents acceptance. **Retry verification** repeats checks without authorizing implementation. Request a scope change to fix behavior. Compare the previous plan and check examples before approving a replacement. Declining leaves the paused plan in place. A replacement starts at the last verified task commit, even if an end-to-end check failed there.
6. **Accept alpha** records the operator and the reviewed revision. The branch stays local. Merge and deployment are separate decisions. On the project page, reopen **Preview, evidence and scope changes** to inspect the accepted work or propose changes. **Add a feature** starts from the last verified revision while a scope change is pending, building, failed or declined. A later check that finds that delivery unavailable, or a fresh brief, ends this preference.

## Planning without a worker

Run `npm run dev:demo` and open [Projects](http://localhost:3271/auth/local?returnTo=/projects). On a new project, follow **Plan from a brief** on the access review screen. An imported project also supports planning before configuration. Use **Settings** to connect a local client or enter a provider key. The preview creates a temporary encryption key. Restarting clears its keys, selections, drafts and proposals.

**What gets shared?** lists the inputs before you send them. Brief-only planning shares the brief, answers, project memory, accepted [insights](project-memory.md) and any previous proposal, scope and change request with the selected provider. Keep secrets out of these inputs. This works without a database, checkout, baseline or execution permission. The provider still needs a working login or API key and a network connection. A brief-only plan is for review and cannot authorize tasks. Metered proposals always use this mode.

For review-only plans the agent groups checks under each task. AgentOS assigns IDs and dependencies in task order, then validates the same saved plan format as a verified project. Every automated check ends with an assertion. A manual check describes the procedure and expected result. The preview lists these checks for review without running them.

**Continue to build** checks the same plan against the local branch, trusted command, execution configuration and remaining task depth. It keeps the brief and decisions without a new model request. It does not send the source to the planner. This step verifies execution prerequisites, not whether the plan fits the existing page. Inspect the proposed changes or request a revision if you want the agent to consider existing code. Approval independently checks the snapshot and subscription again.

In a temporary preview use **Export → Save plan file**. Restore the JSON in an empty durable project under **Plan from a brief → Restore a saved plan**. This copies the brief, answers and tasks only. Configuration, provider selection, credentials, delivery history, project memory and approvals stay behind. Review imported tasks before granting access. Download and Copy proposal provide human-readable text.

The builder receives the plan summary, the current task, its linked checks, assumptions and exclusions. The specification also includes the most recent complete question and answer pairs that fit after those checks. Include essential behavior in the reviewed task and test steps, especially after long conversations.

## When delivery needs attention

- **Failed first task.** Return to the project plan and choose **Review plan for retry**. This keeps the proposal and answers without making another planning call. Use **Verify plan for build**, review the current agent and revision, then **Approve and start** for a new attempt. This option is unavailable after a completed task or a scope discovery.
- **Daily capacity.** Compare the proposed task count with the remaining slots on the project page. An approval that no longer fits leaves the proposal open. Return to draft to narrow the brief, or refresh after midnight UTC while the proposal is still valid. The worker reserves the remaining tasks together before dispatch. Unstarted reservations are released on pause. Already started tasks count for the day. A competing claim can pause dispatch before any attempt, and expiry still applies.
- **Worker discovery.** The affected milestone and reason appear on Home and the project. Review the suggestion under **Request a scope change**. Edit or decline it. Requesting a proposal requires another planning call. Check the preserved commit, remaining tasks, changed checks, access and limits before you approve. Ordinary failures do not revise scope.
- **Changed configuration.** After confirming the new baseline, use **Start a fresh brief** on a stopped delivery or its replacement draft. This closes the plan and starts from the configured branch. Previous evidence and branches remain in history. Merge any work you want on that branch and refresh its baseline first.
- **Displayed values.** A labelled value must have visible text in the test viewport. The verifier checks text geometry, transparency and hit testing. A passing manual observation cannot override a failed automated check. Review layout and visual quality separately.

## Answering project questions

The planner gives three concrete answers, or two for a two-way decision. Each has a short title and the exact text that will go into the next request. The brief and replies stay above the question. When a choice is shortened, select it and open **Full answer** to read the rest before sending. An older draft may have only one suggestion. It stays answerable without a new call.

The Inbox links to project planning questions and uses the same controls for agent messages with options. Supply the recommended option first. The interface adds free entry. Older messages without suggestions still accept a typed reply.

For a credential-free preview, run `PASSERINE_DEV_PORT=3377 npm run dev:demo`. Sign in locally, then POST to `/api/test/seed?question=1` from the same origin in the development memory preview. Visit `/projects/e2e-project#alpha` and `/inbox`. This seed leaves an existing brief untouched.

## Files the page loads

Checks, screenshots and **Run app** open one committed `index.html` with all network requests blocked. Passerine applies one rule to that page before it sends a request to an agent, when you prepare or approve a plan, and again at final verification.

| `index.html` loads                                      | Result                                                                          |
| ------------------------------------------------------- | ------------------------------------------------------------------------------- |
| Scripts, stylesheets or images from other hosts         | Accepted. The project says before planning and approval that they will not load |
| Its own images, icons or media files                    | Accepted with the same notice                                                   |
| Its own separate script or stylesheet, such as `app.js` | Refused. Move the code into `index.html` and commit it                          |

A page that depends on a blocked library can look or behave differently in the checks. Approve only if the planned checks make sense without it. An accepted alpha does not show that those files work.

Before planning, Passerine reads the page from the local repository's committed branch. An unreadable page does not stop a brief-only plan, and the page is checked again before approval. A GitHub import is not checked this way because an alpha needs a local workspace. The rule reads HTML, including imports in inline modules and styles. It cannot see files that a script requests while it runs.

If verification stops, the project names the step that failed. The message leaves out paths, page content and raw errors. If the agent added a separate script or stylesheet, a scope change would start from that same page and be refused. Start a fresh brief to build again from the default branch.

## Supported boundary

Delivery requires a configured local Git repository, durable storage, the process worker, sandboxed baseline tests and Chromium. The first version supports one active plan per project and one root `index.html` of at most 512 KiB, without separate script or stylesheet files of its own. Setup, manual backlogs and other providers keep their own permissions. The default limit is three unmerged deliveries. Reduce scope when either depth or the sum of per-task allowances exceeds the remaining limit.

Each automated journey starts fresh. It can fill a labeled field, click a named button and compare an exact visible value on a labeled element. Use unique accessible labels. The [preview](supervision.md) has no network, shared storage or form submission. Use direct button handlers. Screenshots and text assertions do not prove accessibility, mobile layout or general correctness. Request manual checks for behavior the verifier cannot express.

## Recovery and evidence

- `packages/core/src/alpha-plan.ts` validates coverage and order. `alpha-plans.ts` in the control plane stores immutable revisions, request receipts and an optimistic `alpha:current` pointer as project documents. Refresh a stale tab before making another decision. An interrupted planner or repository draft request can be explicitly retried after 150 seconds.
- `alpha-activation.ts` persists a reserved binding before populating a paused queue. Reconciliation finishes interrupted writes. Ordinary queue controls cannot authorize this work. `delegatedTask` in `packages/core/src/delegation.ts` rechecks the grant and predecessor before using it. Editing project memory, switching models or changing configuration can require a fresh decision.
- `apps/control-plane/src/local-system/page-resources.ts` holds the page rule for planning, approval, verification and review.
- `alpha-verification.ts` checks out the exact commit, reruns the baseline and calls `scripts/verify-alpha.mjs`. Separate evidence records link observations to a proposal, run and commit. A later manual result links to earlier evidence. Verification claims older than three minutes can be recovered. If a branch moved, restore or review the intended source before continuing.
- The [browser trial](../codex/phase-three-trial.md) uses disposable projects. Run `pnpm test:alpha` with PostgreSQL 16 on the PATH. The trial replaces only the subscription client and database transport. It creates the projects through Setup and invokes reconciliation at known checkpoints.
