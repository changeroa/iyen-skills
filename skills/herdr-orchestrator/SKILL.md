---
name: herdr-orchestrator
description: Orchestrate parallel tasks from an agent running inside a Herdr-managed pane. Use Herdr's CLI and local Socket API to plan work, assign agents to helper panes, tabs, and worktrees, monitor progress, integrate results, verify outcomes, and clean up. Use when the user explicitly requests task orchestration or multi-agent collaboration through Herdr. External agents that connect to Herdr from outside a managed pane are not supported. Reading, searching, translating, reviewing, or editing this skill alone does not authorize launching agents.
---

# Herdr Multi-Agent Orchestration

This skill applies **only to orchestrators and workers running inside Herdr-managed panes**. Before starting orchestration, confirm that `HERDR_ENV=1` and that `HERDR_SOCKET_PATH` and `HERDR_PANE_ID` are present. If any required variable is missing, stop. Do not search for another Herdr session, discover a default socket from an external terminal, or attempt to work around the missing environment. Environment variables alone do not establish that the server or pane is still valid: verify both against the running server.

Use Herdr's CLI and local NDJSON Socket API to own the user's task from planning and delegation through integration, verification, and resource cleanup. Do not support a path in which an orchestrator started outside Herdr remotely controls an existing Herdr session.

When the user explicitly requests using this skill for a task, treat that request as authorization to create the helper panes, tabs, and worktrees and start the agents needed for in-scope parallel work. Do not request separate approval for each pane or assignment. Merely searching, reading, translating, reviewing, or editing this skill is not authorization to launch agents. Follow all higher-priority execution, delegation, and permission constraints.

If another orchestrator has assigned you a bounded task, act as its worker. Stay within your assignment, report the outcome, and do not create additional agents unless that responsibility was explicitly delegated.

## 1. Verify the Herdr-Internal Environment and Control Interfaces

### Required environment and connection verification

Herdr injects `HERDR_SOCKET_PATH`, `HERDR_ENV=1`, `HERDR_WORKSPACE_ID`, `HERDR_TAB_ID`, and `HERDR_PANE_ID` into processes launched in managed panes. Before performing any work:

1. Verify that `HERDR_ENV` is exactly `1`.
2. Verify that `HERDR_SOCKET_PATH` and `HERDR_PANE_ID` are nonempty.
3. Send `ping` to the running Herdr server **using only the socket specified by `HERDR_SOCKET_PATH`**. CLI calls must target that same server through the inherited environment. Do not specify `--session` to select a different session.
4. Pass the actual value of `HERDR_PANE_ID` as `caller_pane_id` to raw `pane.current`. Verify that the returned pane exists on the selected server and record its `pane_id`, `terminal_id`, `workspace_id`, and `tab_id`.
5. If the server response disagrees with the environment or caller identification fails, do not substitute the UI-focused pane. The only exception is recovery from a known pane move, where an existing execution record can establish continuity of the same terminal and agent. If identity cannot be established, stop control operations.

Do not use default-socket discovery, a `HERDR_SESSION` fallback, or snapshot-based guessing of an external caller's pane. Do not skip connection verification merely because `HERDR_ENV=1` is present. A cross-workspace move can change a public `pane_id`; do not assume the environment variables of an already-running process will automatically update after the move. Recover in-flight moves through the current server state and terminal/session continuity recorded in the ledger.

Raw sockets use Unix domain sockets on Unix and named pipes on Windows. Choose a platform-appropriate client. Because `HERDR_SOCKET_PATH` is injected by Herdr, there is no need to construct a platform-specific default path.

`herdr api schema --json` prints the schema bundled with the installed CLI. It does **not** verify a live server connection. Check the installed CLI help and schema, the server's version, and actual responses before relying on a feature. Do not assume that every feature in online documentation is available in the currently running server.

Ignore unknown response fields and handle unsupported methods or options as normal feature errors. Use a compatible alternative only if it preserves the required guarantees. Do not restart or upgrade a running Herdr server without authorization simply to obtain a feature.

### CLI and Raw Socket

Prefer CLI wrappers for simple one-shot operations and the Raw Socket API for persistent event subscriptions or direct protocol control. The two interfaces share the same control surface; do not incorrectly classify atomic waits, worktree operations, or metadata reporting as Raw-only features.

| Purpose | Available preferred interfaces |
| --- | --- |
| Initial and recovery snapshot | `herdr api snapshot` or `session.snapshot` |
| Create and clean up panes, tabs, or worktrees | CLI with explicit targets or the corresponding raw methods |
| Combine prompt submission and waiting | `herdr agent prompt … --wait` or `agent.prompt` with an inline `wait` |
| Inspect the current process | `herdr pane process-info --pane <id>` or `pane.process_info` |
| Wait for ordinary shell output | `herdr pane wait-output <id>` or `pane.wait_for_output` |
| Display-only metadata | `herdr pane report-metadata <id>` or `pane.report_metadata` |
| Lifecycle event stream | `events.subscribe` on a dedicated persistent connection |

Send each Raw request as one UTF-8 JSON object followed by a newline. Match the returned `id`, inspect `result` or `error`, and accumulate partial socket reads into complete newline-delimited JSON messages. Keep the event-subscription connection separate from other requests and long waits so it can be consumed continuously.

Explicitly pass verified IDs to operations on existing resources. For example, specify the workspace when creating a tab and the source pane when splitting a pane. Do not require a nonexistent target ID for global snapshots, listings, or creation of an entirely new workspace.

As a control policy for this skill, avoid `--current` and implicit target selection. However, do not claim that `--current` always means UI focus: some CLI behavior uses the invoking pane's environment. Distinguish actual CLI semantics from this skill's stricter explicit-target policy.

## 2. Manage Scope and Responsibility Through a Task Ledger

**Use the Task Ledger as the authority for assignments, edit scope, verification, and cleanup permissions; use the Herdr server as the authority for live runtime state.** Treat ledger copies of locations and statuses as timestamped caches.

For a new orchestration run, create a unique `run_id`, initialize an empty ledger, and register the verified orchestrator. To resume an interrupted run, load and revalidate the previous ledger. Never discard records of outstanding tasks or resources created by the earlier run when initializing state.

Register only resources you created or resources explicitly assigned to you by the user or a parent orchestrator. Do not adopt an existing idle agent merely because it shares a tab, workspace, or directory. A ledger entry records existing authority; adding an entry does not itself grant authority.

Minimal structural and identity metadata reads are permitted for discovery, caller identification, or move/reconnect recovery. Do not expand this exception into reading unassigned panes' conversations or terminal contents, sending prompts or keys, renaming, or closing them. Discard irrelevant events received through broad subscriptions rather than retaining or acting on them.

Represent at least the following information. These are local ledger fields, **not** Herdr API parameters.

| Category | Record |
| --- | --- |
| Run | `run_id`, verified `HERDR_SOCKET_PATH`, orchestrator identity, reporting channel |
| Worker | Stable `worker_id`, current `pane_id`, `terminal_id`, complete `agent_session` when available, verifiable process evidence |
| Location and paths | `workspace_id`, `tab_id`, assigned work directory, observed `foreground_cwd`, worktree path and provenance |
| Assignment | `task_id`, `attempt_id`, assigned worker, dependencies, writable files/shared resources, output path |
| Runtime and verification | Observed agent status, read timestamp, cache validity, task progress, verification commands and results |
| Creation and teardown | Creation response, whether created by this run, temporary flag, cleanup eligibility, changes/results/original display values to preserve |

Use `worker_id` and `task_id` as stable local ledger keys. A `pane_id` is an address that may change after a move. Record `tab_id` for location and explicit API targeting, **not** as an ownership boundary; never confine all workers to a mandatory `goal_tab_id`.

Record the entire `agent_session` object (`source`, `agent`, `kind`, `value`) only when the server provides it. Do not invent missing values or equate sessions based solely on `value`. The same `terminal_id` does not prove that the same agent remains inside that terminal.

If `agent_session` is unavailable, combine creation and launch responses, known agent type, verifiable process information, and assignment history. Reconcile a session reference if it becomes available later. If a reference changes, disappears, or creates uncertainty about the occupant, stop input and cleanup for that target until identity has been reverified.

If `foreground_cwd` is unavailable, cross-check any available foreground-process paths and launch records. Do not mistake the pane/workspace `cwd` for the live foreground process directory. Defer edits that depend on knowing the actual work directory until it can be verified.

## 3. Subscribe First, Then Read the Current State

After completing the required environment, connection, and caller checks in Section 1, bootstrap in this order:

1. Open a dedicated `events.subscribe` connection to the verified `HERDR_SOCKET_PATH`. Subscribe to the necessary event types **without individual `pane_id` filters** so newly created or moved workers can be observed.
2. Confirm `subscription_started` in the initial response. If the request fails, do not assume any entries were subscribed.
3. Keep consuming that stream while requesting `session.snapshot` or running `herdr api snapshot` over a separate connection.
4. Use the snapshot to establish live structure and identity, then reconcile ledger targets with current server state. Mark events received during the snapshot as reasons to reread affected resources.
5. Confirm that the orchestrator pane in the server response matches the initial verification before creating or dispatching work.

Candidate subscriptions include `pane.agent_status_changed`, `pane.agent_detected`, `pane.exited`, `pane.closed`, `pane.moved`, `tab.closed`, `workspace.closed`, and `worktree.removed`. Choose among them according to supported event types and what the run actually needs.

Exclude unnecessary high-frequency events such as `pane.scroll_changed`, `pane.focused`, and `pane.updated` to reduce client processing. The server's retained event history is shared across event types, so this filtering **does not guarantee prevention of `events_lost`**.

When passing `HERDR_PANE_ID` to raw `pane.current`, substitute its actual environment value; do not send the literal string `"$HERDR_PANE_ID"` in JSON. Never infer the caller's identity from UI focus. If a move or reconnect invalidates the recorded public pane ID, compare the ledger's prior `terminal_id`, available `agent_session`, and a fresh snapshot to confirm continuity. If caller identity cannot be recovered, stop rather than silently switching targets.

## 4. Divide Independent Work and Choose Appropriate Placement

At the start and at major phase transitions, analyze dependencies, edit scopes, and shared state. Actively delegate independent subtasks in parallel; enforce ordering only where one task depends on another. Define each worker's boundaries and acceptance criteria before reusing an available ledger-owned worker or creating a new resource.

Assign at most one writer at a time for each real file or other shared mutable resource. Separate worktrees do not eliminate conflicts involving a shared database, port, cache, or generated output. When work overlaps, pause the affected edits, preserve existing changes, and specify clear ownership or an ordered handoff before proceeding.

Choose placement based on the work. Do not impose a single-tab rule, a mandatory home tab, or an arbitrary maximum pane count.

| Work characteristic | Placement |
| --- | --- |
| Independent file changes or research in one checkout | Split an authorized pane |
| A separate display arrangement is preferable | Create an auxiliary tab in an explicitly identified workspace |
| Branch, checkout, or build isolation is needed | Create a child worktree from an explicit source repository with `worktree.create` |

Replace the placeholders with verified values and target the same server identified by `HERDR_SOCKET_PATH` in Section 1.

```bash
herdr pane split <source_pane_id> --direction right --cwd <absolute_repo_path> --no-focus
herdr tab create --workspace <workspace_id> --cwd <absolute_repo_path> --no-focus
herdr worktree create --workspace <source_workspace_id> --branch <task_branch> --no-focus
```

Use `--no-focus` or `"focus": false` on creation and movement operations where supported. Do not arbitrarily invoke focus or zoom actions that disrupt the user's view. `--no-focus` does not guarantee that every layout operation preserves Zoom. If a zoomed tab prevents a move or split, or the operation would require disabling Zoom, choose another suitable location rather than changing the user's zoom state.

Use IDs from authoritative creation responses; never guess sequential IDs. Check `.result.pane` for a CLI pane split, `.result.tab` and `.result.root_pane` for tab creation, and the returned workspace, tab, root pane, and worktree records for worktree creation. Register resources in the ledger immediately after creation so they remain tracked even if agent startup fails.

For raw `worktree.list/create/open`, specify at most one of `workspace_id` and `cwd`; pass absolute paths for raw `cwd` and `path` values. Do not add an unnecessary path to a request already identifying a workspace. For `worktree.open`, specify exactly one of `path` and `branch`.

A worktree command may reuse an existing local branch. Check for branch-name collisions before creating a task branch. Inspect the worktree's base commit and any uncommitted changes in the source checkout; do not assume those uncommitted changes automatically appear in a new checkout.

Start agents only in Herdr-managed panes with an available shell prompt. `agent.start` does not create a pane. Confirm that the shell owns the foreground and that another command, editor, or agent is not receiving input. After startup, verify the actual agent and input readiness, then refine its identity record in the ledger. Workers must also run inside managed Herdr panes; do not start them in independent external terminals.

On macOS, `pane.send_input` / `pane run` and `agent.start` may reject an encoded input line exceeding the terminal's current canonical input limit, including Enter. Do not rely on a fixed byte threshold. Keep launch commands short and send detailed assignments to a ready agent with `agent.prompt`, or save a task specification file accessible to the worker and send its absolute path. Do not split long shell commands in ways that break quoting or semantics.

Each assignment must include:

1. `run_id`, `task_id`, `attempt_id`, the verified orchestrator pane ID, and reporting channel.
2. Objective, relevant context, dependencies, and any appropriate skill or approach.
3. Verified working path and exact files or resources the worker may modify.
4. Constraints, expected deliverables, and acceptance criteria.
5. Required verification commands and a reporting format or a unique output-file path.
6. Instructions to report blockers and ownership conflicts immediately, coordinate before expanding scope, and respect limits on further delegation.

## 5. Combine Prompt Submission and Waiting

Assign a new independent task only to a worker whose identity is verified and who is ready for input. Follow-up messages to a worker that is already `working` are possible, but do not assume their associated wait tracks a new task separately from the ongoing turn.

For new assignments, combine prompt submission and wait registration, using the CLI form below or an equivalent raw `agent.prompt` with an inline `wait`:

```bash
herdr agent prompt <pane_id> "<task_prompt>" --wait --until idle --until done --until blocked --timeout 300000
```

Confirm the actual type, accepted values, and defaults of raw `wait.until` from the installed schema. Do not infer whether raw JSON expects an array or a string from repeated CLI flags.

Choose a finite, task-appropriate wait timeout. Handle different workers' dispatches and waits independently; waiting for one worker must not prevent consuming the event stream or assigning other work.

Server-side occupant pinning prevents a replacement agent from satisfying the original occupant's wait. Combining prompt and wait avoids the race between separate submissions, but it does **not** guarantee that:

- If the target was already `working`, the wait cannot be satisfied by the end of an earlier ongoing turn.
- A separately invoked `agent.wait` cannot return immediately because the current state already meets its condition.
- A returned wait establishes that this `task_id` was accepted, executed, or completed successfully.
- A wait timeout or disconnection automatically cancels the worker's work.

If `agent_blocked` is returned, treat the prompt as **not sent**. Read the detection screen and diagnostics, resolve the blocker, and retry. Do not bypass the blocker by forcing the assignment through `pane.send_input`.

A `timeout`, `agent_prompt_stalled`, or broken connection is **not** proof that the prompt was never sent. Record delivery uncertainty, examine current status and task-specific outputs or evidence of reception, and only then decide whether retrying is safe. Do not treat the request `id` or local `attempt_id` as a server-side idempotency key.

If you only need to observe an already-submitted task, use a status read or wait. Never resend its original prompt simply because a wait was interrupted.

### Ordinary shell processes

Do not use `agent.wait` for arbitrary shell commands such as test runners, builds, or servers. Use output waits, process information, and execution-specific result files instead.

`pane.wait_for_output` / `pane wait-output` can match output that already existed. Use a unique run marker and a real exit code, and verify that the result belongs to the current execution. Do not let the echo of a typed command masquerade as a completion marker; use a result file when practical.

A command disappearing from `pane.process_info` or the shell returning to a prompt does not prove a successful exit. Likewise, `pane.exited` is not proof that a particular test command run inside a shell succeeded.

## 6. Invalidate Caches on Events and Reconcile Current State

Do not establish state by replaying event payloads sequentially over a snapshot. Events and snapshots have no shared sequence boundary, and the order across different subscription entries is not globally guaranteed.

Find relevant ledger records using the identifiers appropriate to each event:

| Event | Records to match |
| --- | --- |
| Pane status, detection, exit, or closure | Current or known previous pane ID, and available terminal identity |
| `pane.moved` | `previous_pane_id`, moved-pane information, known terminal/session |
| `tab.closed` | Ledger resources previously located in that tab |
| `workspace.closed` | Ledger resources previously located in that workspace |
| `worktree.removed` | `workspace_id` and removed worktree path/provenance |

`worktree.removed` may not include a `pane_id`, so do not discard it merely because no pane ID is present. Discard unrelated events. If an event arrived before a creation response was registered, or a move history was lost, do not invent new ownership. Resolve known targets through snapshots and authoritative current reads.

When a relevant event arrives, mark its cached state stale and refresh through authoritative current reads such as `pane.get` or `agent.get`. Serialize reads per worker. If an event arrives while a read is in flight, mark another read as necessary and refresh again when the current read completes. Repeat if further invalidation occurs.

Use `revision` only as supporting evidence of changes within the same resource when provided. Do not treat it as a global sequence across resources or server restarts, or as proof that a cached state can never become stale again.

Immediately before input, reassignment, movement, or closing, reverify current location and occupant. Do not act solely on old ledger values. This read does not eliminate every race between checking and acting, so prefer occupant-aware agent APIs for input to recognized agents.

### Lost events and reconnection

Treat `error.code: "events_lost"` as closure of that subscription connection. Apply the same recovery procedure if an unexpected disconnect or server restart makes cached state unreliable. Recover **only against the server originally verified through `HERDR_SOCKET_PATH`**; do not switch sockets or sessions.

1. Mark runtime caches stale and pause input and cleanup that rely on them until revalidation.
2. Establish a new subscription to the same server and confirm `subscription_started`.
3. Keep reading the stream while obtaining a fresh snapshot on another connection.
4. Preserve the ledger's ownership, assignment, and creation records; reconcile every registered target's existence, location, occupant, and actual working path.
5. Reverify the orchestrator itself against its prior `terminal_id` and available `agent_session`. Do not blindly trust a stale environment `HERDR_PANE_ID` as the current public ID.
6. Perform necessary authoritative rereads and wait recovery before resuming control. Stop if identity cannot be recovered.

Recovery restores current state; it does not reconstruct lost historical events, evidence of task acceptance, or completion outcomes. If loss recurs, improve reader throughput or reduce client processing load and repeat reconciliation.

### Moves, replacements, blockers, and completion candidates

**Pane moves:** Treat the new ID in a `pane.moved` event as a discovery hint. Confirm the original terminal and occupant remain continuous through authoritative current reads, then update `pane_id`, `workspace_id`, and `tab_id` in the ledger. If successive moves have invalidated an intermediate ID, locate the known terminal/session in a fresh snapshot.

A mere location change must not suspend a task or be treated as an occupant replacement. However, a cross-workspace move may cause an existing wait to return `agent_not_running` or another interruption. Confirm the same occupant at the new ID, reread its status, and register a fresh wait **only if needed**. Do not resend the prompt.

**Occupant replacement or exit:** If the actual process exits, a different session replaces it, or the occupant cannot be verified, suspend the old assignment and preserve its results. Do not automatically give the old permissions or assignment to a new agent that appears in the same pane. If necessary, record a deliberate reassignment with a new `attempt_id`.

**Blocked:** If you observe `blocked`, receive `agent_blocked`, or receive `agent_not_ready` during startup, diagnose the cause:

```bash
herdr pane read <pane_id> --source detection
herdr agent explain <pane_id> --json
```

A detection result is not permission to approve an action. Resolve questions covered by the existing scope and authorization; request the user's decision only where needed and explain the reason. When deliberately answering an approval or question UI, send keys to the verified agent target. Use Herdr key-combo strings such as `enter`, `esc`, and `ctrl+c`, not `prefix+` bindings.

**Completion candidates:** Treat `idle` and `done` as signals to begin result verification. In Herdr, `done` is effectively an idle state that has not yet been seen; TUI presentation and API status need not appear identical. `unknown` is not success. If detection and the visible screen disagree, diagnose them before further input. Neither `idle` nor `done` proves that all background work belonging to that worker has stopped.

## 7. Make Tasks Visually Traceable in Herdr

On assignment, label the pane with a task ID and a short purpose:

```bash
herdr pane rename <pane_id> "[T-01] Auth API"
```

When taking over an existing pane, record its original label and presentation values. Use one stable metadata `source` for the controlling orchestrator rather than creating a new source for every task.

Set display-only titles, displayed agent names, state labels, and tokens using `pane.report_metadata` or the `pane report-metadata` CLI. For example, use state labels such as `working: "Implementing"`, `done: "Awaiting result review"`, and `blocked: "Needs input"`. Represent task verification separately in a ledger state or task token rather than altering the semantic agent status.

Choose collision-resistant token names, such as `herdr_task` and `herdr_task_state`. Tokens are patches to each resource, not isolated namespaces per `source`. The `agent` and `applies_to_source` guards do **not** apply to token updates.

Check the actual sidebar configuration before claiming that a token appears in the Agents view. Successfully reporting a token does not guarantee it is visible in the UI. Prefer available pane labels, titles, and state labels; do not arbitrarily replace global sidebar filters or user settings just to show your tasks.

Do not call `pane.report_agent`, session-reporting APIs, or authority-clearing APIs to simulate task progress. Leave semantic lifecycle and native session reporting to the agent's actual integration.

Use TTL when useful and refresh only the display information still needed. If reports may arrive out of order, manage a monotonically increasing `seq` per source. A lower or equal `seq` may be accepted by the API but ignored by the pane state.

## 8. Integrate, Verify, and Then Clean Up

Collect the task-specific results, changed files, verification commands and exit codes, and outstanding issues for the exact `task_id` and `attempt_id` from output files or the worker's terminal:

```bash
herdr pane read <pane_id> --source recent-unwrapped --lines 120
```

If recent output is truncated or incomplete, read the agreed result file. Use an appropriate source such as `visible` or `detection` to inspect an active agent screen. Some long historical reads can scroll the user's pane; prefer result files when preserving the user's view matters.

Do not count an old result from a previous attempt as the current attempt's output. Compare the actual changes to the authorized edit scope and acceptance criteria, integrate as needed, then verify the final combined result. Check for integration-only risks and required validations, but do not rerun costly checks without a reason when reliable evidence is already available.

Mark a task verified in the ledger only after confirming its success. Distinguish failed, pending, and uncertain outcomes. Neither the worker's lifecycle status nor its self-report alone establishes completion.

Clean up in this order, preserving the following boundaries:

1. Preserve results and verification evidence. Do not leave the only copy of a required result inside a worktree that you intend to remove.
2. Reverify the same occupant and current presentation state. Clear **only tokens you set**, using `null` or `--clear-token`. Restore or clear titles, displayed names, state labels, and original pane labels only to the extent you changed them and the API supports it. Do not overwrite another reporter's newer values.
3. Recheck that each resource was created temporarily by this run, is still serving the same task, and has no ongoing work. Never close a preexisting user resource merely because it appears in the ledger.
4. Close temporary panes and tabs after preserving needed results. Determine which other resources will disappear if a container is closed. If a user pane has been moved into it or closing it would remove the final resource in a preexisting workspace, preserve it rather than expanding the cleanup scope.
5. Remove a child worktree with non-force `worktree.remove` only after confirming that changes, untracked files, and needed artifacts have been preserved and integration is complete. Choose an order that does not prematurely destroy workspace information needed for cleanup.
6. `workspace.close` closes Herdr's open workspace state; it is not the same as deleting a Git checkout. `worktree.remove` does not delete the branch. Do not use `force`, group close, server shutdown, or arbitrary branch deletion for routine cleanup.
7. Verify close/remove responses and update the ledger. Preserve resources with unsaved changes or resources the user will continue using, and report their locations and why they remain.
8. After final reconciliation, close event subscriptions and auxiliary connections.

The final report must state what was achieved, the important changes, validations and their results, remaining constraints or blockers, and any preserved resources. Claim completion only for work actually verified.

## API References

When commands, fields, or defaults are uncertain, inspect the installed help and schema first, then consult the matching official documentation for that version.

- [Socket API](https://herdr.dev/tui/docs/socket-api/)
- [CLI reference](https://herdr.dev/tui/docs/cli-reference/)
- [Agent automation](https://herdr.dev/tui/docs/agent-automation/)
