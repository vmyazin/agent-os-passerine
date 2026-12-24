# Supervising local projects

## Try the dashboard

After installing the workspace dependencies and Playwright Chromium, run `npm run dev:demo`. Open [Home](http://localhost:3271/auth/local?returnTo=/), then choose **Load sample project** in the empty memory preview. The browser uses a development-only session. The sample comes from the local seed route and creates no worker requests. Refreshing keeps records until the server restarts. Repositories you deliberately create in `.turbo/preview-workspaces` are on disk.

1. Find the failed export under **Needs attention** and open an approval in the inbox.
2. In **Ready to test**, open the focus-session delivery. Compare the earlier and later revisions on desktop and mobile. The later sample adds a progress indicator.
3. Select **Test this flow** and click **Add a session** inside the preview. The count changes from two to three. Resetting the test discards its input.
4. Choose **Request a change**, describe the outcome and follow the link to the paused task. The task retains the original run and commit. On a configured durable project, resume to start a supervised run. A newer configuration or an unavailable base blocks the follow-up. A completed follow-up can be compared with its parent on Home.
5. Save constraints in **Project memory**. New feature runs receive a snapshot of those decisions. Change the agent under **Settings** and revisit the project. Existing runs keep the original choice. Memory is shared with the selected worker. Keep credentials out of it. Optional [insights](project-memory.md) are suggested by a model and reviewed by you.

## Assign real work

Follow [local setup](local-setup.md) and enable a [Codex](codex-subscription.md), [Claude Code](claude-subscription.md) or supported metered model. Back up the intended database and apply migrations through `0028_project_documents` before starting a durable worker. Import grants inspection only. Confirm baseline execution and configuration in Setup, then start a feature or an ordered backlog. The local worker allows one active task per project, with two active projects by default. An approval wait frees its slot.

For a narrowly defined change, create a paused backlog. Under **Delegate this milestone**, specify the one allowed file and required text per task, agent, command, per-task budget and expiry. Read the actual checks. A text match alone cannot establish behavior. Supply project tests that exercise the expected interactions. Approve scope, then resume. A grant covers one attempt per task. Changed decisions, scope, configuration or a retry can invalidate it. Pause to withdraw the grant. When completed tasks prevent approving the full list again, return to supervised approval or create a new milestone.

## Resume a stack after merging

The default limit is three outstanding deliveries. When the next task pauses for depth, review and merge the latest delivery into the configured local default branch. Keep the published branch and use a fast-forward or a merge that preserves the commit IDs. Resume the paused milestone. Passerine checks Git ancestry and keeps the reviewed commit as the parent for comparison. Changes made separately on the default branch are outside that review. A squash, rebase, changed configuration or missing base may require applying the new head in Setup and starting a fresh backlog. Existing acceptance tests remain in the delivered project.

## Preview and extend a completed feature

Use **Preview on project page** from a successful local run, or select a **Completed feature** on the project and choose **Preview feature**. The picker includes older published revisions beyond Recent runs. Its URL records the selected run. Changing the preview leaves the follow-up base unchanged.

The local browser session can preview a pinned root `index.html` with JavaScript modules, CSS, fonts and images. Regular browser assets come from the root or the listed asset directories in `feature-preview.ts`. Only the name and version of the root package manifest are exposed. The server reads at most 256 files totaling 8 MiB from Git, ignores symlinks and uses a separate random URL for each revision. The iframe retains an opaque origin. If the revision has no root page or exceeds those limits, the project shows up to 100 changed paths. Open **Developer server** to explicitly run a trusted project with a server script. **Remove checkout** cleans up a scratch checkout without a server.

**Add a feature** and **Start a follow-up** show the starting commit. A verified or accepted alpha and its newest successful continuation take priority over a newer independent experiment. Otherwise the latest successful ordinary local feature under the current configuration is used. The selector also permits an explicit different revision or the configured base. The server checks provenance, concurrent work and remaining chain depth again at submission. A full chain needs a merge before another continuation.

## Run a delivered app in its own tab

Choose **Run app** beside a local alpha revision on Home or the project. The project page embeds the app in a sandbox and offers **Open app** for a separate tab. Home opens a new tab directly. Only the configured local control plane origin may frame the app. Resize the window, use the keyboard and try sample data. Record your observation back in Passerine. Running the app never changes verification or acceptance.

Each revision gets a separate loopback port and an unguessable link. Keep that link private. **Open app** reuses the server. **Stop app** closes the port. Close any open tabs to end the already loaded page. The server also stops after 30 minutes or when Passerine exits. At most six revisions can run at once.

For the alpha review, only the recorded `index.html` is served, even when the working folder is on another branch. Its JavaScript runs in a sandboxed browser document. It has no shared storage or permission to load external resources. The server runs no project scripts. Reloading starts the app over. Use the separate developer preview for framework projects.

## Review boundaries

Home shows open questions and actionable approvals independently of recent activity. It lists all open milestones and uses the 20 most recently updated runs for failures and deliveries. It refreshes while visible. Opening the local feed requests screenshots for successful local deliveries from that activity window. Review requires an authenticated browser session and local development origin. The server resolves the recorded repository against the workspace root and reads the root `index.html` Git blob at the published SHA. Only pages up to 512 KiB without separate script or stylesheet files of their own are supported. [Files from other hosts](brief-to-alpha.md#files-the-page-loads) stay blocked. No project installation or development server runs for a capture.

A separate Playwright Chromium process uses a sandboxed frame, an offline browser context, blocked requests, no service workers and a restrictive content security policy. The dashboard receives screenshots and a text summary. Desktop is 1280 × 800 and mobile is 390 × 844. The first capture pair is stored in the project's versioned document store. Protect that database like the repository. Interactive checks replay up to 20 actions from the start. Nondeterministic pages may diverge. Use sample data only. Screenshots do not establish test success. Open the run for verification evidence.

For a framework app, use the separate developer preview from the run only after reviewing the delivered code. It checks out the published commit and may execute repository scripts on the host. It carries different risks from the offline reviewer. The memory preview cannot execute durable queues. The [fixture trial](../codex/phase-one-trial.md) exercises the delivery pipeline without cloud accounts.
