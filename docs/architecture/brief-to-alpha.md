# From a brief to a verified alpha

Open a project or use the shortcut on the [local access review](local-setup.md) screen. Select **Plan from a brief** and describe the outcome, who needs it and what to leave out. For example, ask for a one-session invoice tracker for a freelancer who needs to see what is unpaid. Exclude PDF export and online payments.

The project and Home show live progress from the saved brief through planning, approval, building and verification. Submitting an action gives immediate feedback on the project. Visible pages refresh about every four seconds during work. Home also listens for changes in other tabs. Open **View run activity** for individual steps. The full approved scope stays under **Approved plan and requirements**.

Approval dispatches the first task immediately after authorization. The periodic sweep still handles interrupted starts, later tasks and final verification. Waiting for a check does not mean a model is running.

## Decisions you control

1. Enter a brief. **Save draft** is optional and stores the brief without calling an agent. An [inspection-only import](project-sources.md) allows saving a draft.
2. **Generate proposal** names the agent, saves the brief and sends one read-only request. The default in Settings takes precedence over the project's model. If neither is set, choose a connected agent next to the brief. Use [Codex through ChatGPT](codex-subscription.md), [Claude Code](claude-subscription.md), or explicitly select a metered model. Metered requests incur token charges. An unavailable agent blocks the request. There is no automatic fallback or retry. If asked a question, choose an option or write your own answer. **Continue** saves your answer and sends one more request to the named agent. **Save for later** records your answer without calling the agent. Reopen the project to see elapsed time or the reply. If a request fails, the saved conversation remains. A retry uses another request and can incur charges.
3. Review every outcome, sample, assumption and exclusion. The permitted files are listed above the tasks. Expand **Test steps** for individual actions and the ordered tasks for dependencies and required text. Open **Project brief and planning details** to inspect the full revision, check usage or reread the conversation. Use **Revise** to send changes with the previous proposal and decisions. Sending a revision closes the earlier approval opportunity. Use **Download** or **Copy proposal** to keep a text copy before restarting a memory preview. For a verified subscription proposal, **Approve and start** binds that exact revision. Each task has one attempt. The plan expires 24 hours after generation. Project limits bound daily tasks and execution time. Remaining subscription quota is unknown. Subscription failure stops work.
4. Watch Home and Inbox. Queued work uses the existing feature runner. Interim screenshots are previews. Only a clean checkout of the last published commit establishes readiness. Use **Pause and withdraw approval** to stop future work. A running process may finish, and the workflow checks permission again before publication.
5. **Needs your test** means a check requires human observation. Try the sample and record what happened. A failed or incomplete check prevents acceptance. **Retry verification** repeats checks without authorizing implementation. Request a scope change to fix behavior. Compare the previous plan and check examples before approving a replacement. Declining leaves work paused. A replacement starts at the last verified task commit, even if an end-to-end check failed there.
6. **Accept alpha** records the operator and the reviewed revision. The branch stays local. Merge and deployment are separate decisions. On the project page, reopen **Preview, evidence and scope changes** to inspect the accepted work or propose changes.

## Planning without a worker

Run `npm run dev:demo` and open [Projects](http://localhost:3271/auth/local?returnTo=/projects). On a new project, follow **Plan from a brief** on the access review screen. An imported project also supports planning before configuration. Use **Settings** to connect a local client or enter a provider key. The preview creates a temporary encryption key. Restarting clears its keys, selections, drafts and proposals.

**What gets shared?** lists the inputs before you send them. Brief-only planning shares the brief, answers, project memory and any previous proposal, scope and change request with the selected provider. Keep secrets out of these inputs. This works without a database, checkout, baseline or execution permission. The provider still needs a working login or API key and a network connection. A brief-only plan is for review and cannot authorize tasks. Metered proposals always use this mode.

For review-only plans the agent groups checks under each task. AgentOS assigns IDs and dependencies in task order, then validates the same saved plan format as a verified project. Every automated check ends with an assertion. A manual check describes the procedure and expected result. The preview lists these checks for review without running them.

For a build, set up a durable local project and select a subscription in Settings or the project configuration. Send a revision or return to the draft and generate a new proposal. The server checks the worker, command, pinned Git snapshot and passing baseline. The request also includes committed root `index.html`, trusted command name and remaining depth. Approval rechecks the source and selection.

## When delivery needs attention

- **Daily capacity.** Compare the proposed task count with the remaining slots on the project page. An approval that no longer fits leaves the proposal open. Return to draft to narrow the brief, or refresh after midnight UTC while the proposal is still valid. The worker reserves the remaining tasks together before dispatch. Unstarted reservations are released on pause. Already started tasks count for the day. A competing claim can pause dispatch before any attempt, and expiry still applies.
- **Worker discovery.** The affected milestone and reason appear on Home and the project. Review the suggestion under **Request a scope change**. Edit or decline it. Requesting a proposal requires another planning call. Check the preserved commit, remaining tasks, changed checks, access and limits before you approve. Ordinary failures do not revise scope.
- **Changed configuration.** After confirming the new baseline, use **Start a fresh brief** on a stopped delivery or its replacement draft. This closes the plan and starts from the configured branch. Previous evidence and branches remain in history. Merge any work you want on that branch and refresh its baseline first.
- **Displayed values.** A labelled value must have visible text in the test viewport. The verifier checks text geometry, transparency and hit testing. A passing manual observation cannot override a failed automated check. Review layout and visual quality separately.

## Answering project questions

The planner gives three concrete answers, or two for a two-way decision. Each has a short title and the exact text that will go into the next request. The brief and replies stay above the question. When a choice is shortened, select it and open **Full answer** to read the rest before sending. An older draft may have only one suggestion. It stays answerable without a new call.

The Inbox links to project planning questions and uses the same controls for agent messages with options. Supply the recommended option first. The interface adds free entry. Older messages without suggestions still accept a typed reply.

For a credential-free preview, run `PASSERINE_DEV_PORT=3377 npm run dev:demo`. Sign in locally, then POST to `/api/test/seed?question=1` from the same origin in the development memory preview. Visit `/projects/e2e-project#alpha` and `/inbox`. This seed leaves an existing brief untouched.

## Supported boundary

Delivery requires a configured local Git repository, durable storage, the process worker, sandboxed baseline tests and Chromium. The first version supports one active plan per project and one self-contained root `index.html` of at most 512 KiB. Setup, manual backlogs and other providers keep their own permissions. The default limit is three unmerged deliveries. Reduce scope when either depth or the sum of per-task allowances exceeds the remaining limit.

Each automated journey starts fresh. It can fill a labeled field, click a named button and compare an exact visible value on a labeled element. Use unique accessible labels. The [preview](supervision.md) has no network, shared storage or form submission. Use direct button handlers. Screenshots and text assertions do not prove accessibility, mobile layout or general correctness. Request manual checks for behavior the verifier cannot express.

## Recovery and evidence

- `packages/core/src/alpha-plan.ts` validates coverage and order. `alpha-plans.ts` in the control plane stores immutable revisions, request receipts and an optimistic `alpha:current` pointer as project documents. Refresh a stale tab before making another decision. An interrupted planner request can be explicitly retried after 150 seconds.
- `alpha-activation.ts` persists a reserved binding before populating a paused queue. Reconciliation finishes interrupted writes. Ordinary queue controls cannot authorize this work. `delegatedTask` in `packages/core/src/delegation.ts` rechecks the grant and predecessor before using it. Editing project memory, switching models or changing configuration can require a fresh decision.
- `alpha-verification.ts` checks out the exact commit, reruns the baseline and calls `scripts/verify-alpha.mjs`. Separate evidence records link observations to a proposal, run and commit. A later manual result links to earlier evidence. Verification claims older than three minutes can be recovered. If a branch moved, restore or review the intended source before continuing.
- The [browser trial](../codex/phase-three-trial.md) uses disposable projects. Run `pnpm test:alpha` with PostgreSQL 16 on the PATH. The trial replaces only the subscription client and database transport. It creates the projects through Setup and invokes reconciliation at known checkpoints.
