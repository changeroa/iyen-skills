---
name: herdr-orchestrator-pi
description: Orchestrate parallel work from a pi coding agent (pi.dev, @earendil-works/pi-coding-agent) running inside a Herdr-managed pane - start pi workers in helper panes, tabs, and worktrees, dispatch with prompt-and-wait, keep a task ledger, monitor lifecycle, integrate, verify, and clean up. Use when the user asks a pi agent to orchestrate tasks or multi-agent work through Herdr. Codex, Claude Code, and other hosts use herdr-orchestrator instead. Reading, searching, translating, reviewing, or editing this skill alone does not authorize launching agents.
keywords: ["pi", "pi coding agent", "Herdr", "허더", "pi 에이전트", "다중 에이전트", "병렬 작업", "위임", "pane orchestration", "multi agent orchestration", "pi workers"]
---

# Herdr multi-agent orchestration for pi

Based on herdr-orchestrator as published in skillar on 2026-12-03 (private release digest 7f49b44b, Herdr 0.9.5), adapted to pi 1.7.x. Everything below works from this text alone; the optional pi extension only adds live event delivery.

This skill applies only to a pi orchestrator and pi workers running inside Herdr-managed panes. Use Herdr's CLI (and, through the optional extension, its NDJSON socket) to own the user's task from planning and delegation through integration, verification, and cleanup. An orchestrator started outside Herdr does not remotely control an existing Herdr session.

When the user explicitly asks to use this skill for a task, that request authorizes creating the helper panes, tabs, and worktrees and starting the pi workers that in-scope parallel work needs; do not ask per pane. Merely searching, reading, translating, reviewing, or editing this skill is not authorization. Higher-priority execution, delegation, and permission constraints still win.

If another orchestrator assigned you a bounded task, you are its worker: stay in the assignment, report the outcome, and create no agents unless that was explicitly delegated.

Treat run, investigate, debug, implement, fix, verify, and deploy as requests to do the work. A drafted worker prompt is an intermediate artifact, never the result. Before the first Herdr mutation, state the objective and the completion evidence in one or two lines, then proceed.

## 1. Verify the Herdr environment

Herdr injects `HERDR_ENV=1`, `HERDR_SOCKET_PATH`, `HERDR_WORKSPACE_ID`, `HERDR_TAB_ID`, and `HERDR_PANE_ID` into processes it launches. Before any work:

1. Check `HERDR_ENV` is exactly `1` and `HERDR_SOCKET_PATH`, `HERDR_PANE_ID` are nonempty. If not, stop: do not search for another session, a default socket, or a `HERDR_SESSION` fallback.
2. Check the live server through that same socket: `herdr pane get "$HERDR_PANE_ID"` (the CLI targets the inherited socket; never pass `--session`). Record your `pane_id`, `terminal_id`, `workspace_id`, `tab_id`.
3. If the server disagrees with the environment or identification fails, do not substitute the focused pane; stop control operations. The only exception is recovering a known move through ledger continuity (same `terminal_id` and agent session).
4. `herdr api schema --json` shows the installed CLI's schema; it does not prove the running server supports a feature. Check `herdr --version`, CLI help, and real responses before relying on one. Handle unsupported methods as feature errors; never restart or upgrade the server to get a feature.

Use IDs from Herdr responses only; never infer them from position. Pass explicit targets (`--workspace`, source pane, worker name or pane ID); avoid `--current` and implicit targeting as policy.

## 2. Monitoring in pi

pi's bash tool blocks until the command exits, so a pi session cannot hold a raw `events.subscribe` stream by itself. Check your tool list:

- **`herdr_monitor` tool present** (extension installed): call `herdr_monitor` `watch` on every assigned worker pane before dispatching to it - never on your own pane. Herdr `pane.agent_status_changed`, `pane.exited`, and `pane.closed` events then arrive as `[herdr event]` messages while you work. On `[herdr monitor lost]`, re-watch and re-snapshot before trusting cached state. `unwatch` each pane when its assignment closes.
- **No `herdr_monitor`** (for example, the skill was read from skillar without installing anything): use prompt-and-wait dispatch (section 5) and bounded waits, `herdr agent wait <worker> --until idle --until done --until blocked --timeout 120000`, and re-snapshot (`herdr api snapshot`) between waits. Say once that monitoring is in degraded bounded-wait mode. Never wait without a timeout.

To install the extension (optional): read `scripts/herdr-orchestrator.ts` next to this SKILL.md (from skillar, resolve it against this SKILL.md's directory with resources/read), save it as `~/.pi/agent/extensions/herdr-orchestrator.ts`, and restart pi or run `/reload`. It also injects the execution-first policy when a user prompt mentions Herdr. Install only with the user's agreement; it is code that runs in their pi.

After environment checks, bootstrap in this order: start monitoring (watch or note degraded mode), take `herdr api snapshot`, reconcile ledger targets with it, and confirm the orchestrator pane matches section 1 before creating or dispatching work.

## 3. Task ledger

The ledger is the authority for assignments, edit scope, verification, and cleanup permission; the Herdr server is the authority for live runtime state. Keep it in a file in the task directory so it survives compaction. For a new run create a `run_id` and an empty ledger; to resume, load and revalidate the old one and never drop records of outstanding tasks or resources it created.

Register only resources you created or that the user or a parent explicitly assigned. Do not adopt an idle agent because it shares a tab, workspace, or directory. Minimal structural reads for discovery and move recovery are fine; do not read unassigned panes' output, prompt them, rename, or close them.

Record at least: run (`run_id`, socket path, orchestrator identity, reporting channel); worker (`worker_id`, current `pane_id`, `terminal_id`, full `agent_session` when the server gives it, process evidence); location (`workspace_id`, `tab_id`, work directory, worktree path and provenance); assignment (`task_id`, `attempt_id`, worker, dependencies, writable files, output path, model and thinking level - verified or not); runtime and verification (observed status with read time, progress, verification commands and results); creation and teardown (creation response, created-by-this-run, temporary flag, cleanup eligibility, original labels).

Key the ledger by `worker_id` and `task_id`; a `pane_id` can change after a move. `tab_id` is location for explicit targeting, not an ownership boundary. Same `terminal_id` does not prove the same agent is still inside. If the occupant becomes uncertain, stop input and cleanup for that target until identity is reverified.

## 4. Split work and place workers

At the start and at each phase transition, find independent subtasks and delegate them, in parallel where independent and in order where dependent. Define boundaries and acceptance criteria first. Start with one helper; add more only when each has independent work and an owner. Keep trivial or inseparable edits local and say why.

One writer at a time per file or shared resource (database, port, cache, generated output); separate worktrees do not remove those conflicts. On overlap, pause the affected edits, preserve existing changes, and set an owner or ordered handoff before resuming. Never revert unexpected changes just because they were unexpected.

Choose placement by the work; there is no mandatory home tab or pane cap:

```bash
herdr pane split <source_pane_id> --direction right --cwd <absolute_repo_path> --no-focus   # .result.pane
herdr tab create --workspace <workspace_id> --cwd <absolute_repo_path> --no-focus          # .result.tab, .result.root_pane
herdr worktree create --workspace <source_workspace_id> --branch <task_branch> --no-focus  # workspace, tab, root pane, worktree
```

Register each resource in the ledger right after creation. Before a worktree, check for a branch-name collision, the base commit, and uncommitted changes in the source (they do not carry over). Do not change the user's focus or zoom; if a zoomed tab blocks a split, place the worker elsewhere.

Start pi workers only in managed panes at an idle shell prompt:

```bash
herdr agent start <worker_name> --kind pi --pane <pane_id> -- --model <provider>/<model> --thinking <level>
```

A new pane starts a fresh shell; it does not inherit your process environment. Pass what the worker needs (for example `PI_CODING_AGENT_DIR`, `PATH`, credentials by reference) with `pane split --env KEY=VALUE`, and check the worker's `pi --version`. Keep launch lines short: on macOS a long input line can exceed the terminal's canonical input limit. Send long assignments with `herdr agent prompt`, or write a task file and send its absolute path.

Choose `--model` and `--thinking` explicitly; never accept a silent global default. Run `pi --list-models` in the worker's environment. Policy: prefer the cheapest suitable model - a small fast model at medium effort for scoped lookups and repetitive checkable edits; a mid model at medium for bounded implementation with defined checks; the strongest model at medium for ambiguous design, hard diagnosis, or integration decisions; raise effort before switching model. Repair tool errors and missing context before escalating. Details and observed models: [references/model-catalog.md](references/model-catalog.md). Verify the actual values by making the worker's first step `printf '%s/%s %s\n' "$PI_PROVIDER" "$PI_MODEL" "$PI_REASONING_LEVEL"` and reading it back; record unverified values as unverified.

Each assignment includes: `run_id`, `task_id`, `attempt_id`, your pane ID and reporting channel; objective, context, dependencies; verified working path and the exact files or resources it may change; constraints, deliverables, acceptance criteria; required verification commands and a unique report-file path; a duty to report blockers and ownership conflicts at once and not to expand scope or delegate further without permission.

## 5. Dispatch with prompt-and-wait

Give a new task only to a worker whose identity is verified and who is ready for input. Combine submission and waiting:

```bash
herdr agent prompt <worker> "<assignment or path to task file>" --wait --until idle --until done --until blocked --timeout 300000
```

Pick a finite timeout per task. Handle each worker's dispatch independently; in degraded mode, prefer short waits and rotate across workers rather than blocking on one for long.

What the result means:

- `agent_blocked`: the prompt was **not** sent. Read the screen (`herdr pane read <pane> --source detection`, `herdr agent explain <pane> --json`), resolve within existing authorization, retry. Never force it through `pane send-text`.
- `timeout`, `agent_prompt_stalled`, or a broken connection: delivery is uncertain, not failed. Read current status and the report file before deciding to resend. Never resend the original prompt just because a wait was interrupted.
- A returned wait does not prove the task was accepted or succeeded, and if the worker was already `working`, an earlier turn's completion can satisfy it.

For ordinary shell processes (tests, builds, servers) do not use agent waits: use `herdr pane wait-output <pane> --match <unique_marker> --timeout <ms>` with a unique run marker and a real exit code, or a result file. A prompt returning, a process disappearing, or `pane.exited` is not proof of success.

## 6. React to events and recover

Do not rebuild state by replaying events over a snapshot. On a relevant event (or after each bounded wait in degraded mode), mark that worker's cached state stale and reread it (`herdr agent get`, `herdr pane get`). Reverify location and occupant immediately before input, reassignment, move, or close.

- **Moved pane**: treat the new ID as a hint, confirm the same terminal and occupant, update the ledger, re-watch if using `herdr_monitor`; register a fresh wait only if needed. Never resend the prompt.
- **Occupant exited or replaced**: suspend the old assignment, preserve its results, and do not hand its permissions to a new agent in that pane; reassign deliberately with a new `attempt_id`.
- **`blocked`**: read the real question; a detection result is not permission to approve. Resolve what existing scope covers; ask the user only where needed. Deliberate answers use Herdr key names (`enter`, `esc`, `ctrl+c`).
- **`idle` / `done`**: start verification; they are not success. `unknown` is not success.
- **Lost monitoring** (`[herdr monitor lost]`, server restart): mark caches stale, pause input and cleanup, re-watch the same server only, take a fresh snapshot, reconcile every ledger target and yourself, then resume. Stop if identity cannot be recovered.

Handle failures by cause: unavailable model - choose another suitable one or report; tool or command error - fix the method; missing context - supply it; repeated reasoning errors with full context - escalate model or effort and carry findings forward. After two equivalent failures or 90 seconds without evidence-producing progress, mark that task blocked with the reason and continue other work.

## 7. Make tasks visible

Label assigned panes: `herdr pane rename <pane_id> "[T-01] Auth API"`, recording any original label first. For display-only state, use `herdr pane report-metadata` with one stable `source` for this orchestrator and collision-resistant token names such as `herdr_task` and `herdr_task_state`. Do not call `pane report-agent`, session reporting, or `release-agent` to fake progress; semantic lifecycle belongs to the agent's own integration.

## 8. Integrate, verify, clean up

Collect per `task_id` and `attempt_id`: what changed and where, verification commands and exit codes, remaining issues, report file or commit. Read the report file when terminal output (`herdr pane read <pane> --source recent-unwrapped --lines 120`) is incomplete. Never count an earlier attempt's result.

Compare the changes with the authorized scope and acceptance criteria, integrate, and verify the combined result. Mark a task verified only after confirming success; distinguish failed, pending, and uncertain. After each result, check the whole goal and give remaining work an owner.

Clean up in this order:

1. Preserve results and evidence outside anything you will remove.
2. Reverify the occupant; clear only tokens you set; restore only labels you changed.
3. Confirm each resource was created by this run, still belongs to the same task, and is idle. Never close a preexisting user resource.
4. `herdr pane close` / close temporary tabs; `herdr_monitor unwatch` them if watched.
5. Remove a child worktree with non-force `herdr worktree remove` only after its changes are preserved and integrated. `worktree remove` does not delete the branch; do not use force, group close, server shutdown, or branch deletion for routine cleanup.
6. Verify the close/remove responses, update the ledger, and record any deliberately retained resource with its reason.

The final report states what was achieved, important changes, validations and results, remaining limits or blockers, and preserved resources. Claim completion only for verified work.

## References

When a command, field, or default is uncertain, check installed help and `herdr --skill` first, then the docs for that version: [Socket API](https://herdr.dev/tui/docs/socket-api/), [CLI reference](https://herdr.dev/tui/docs/cli-reference/), [Agent automation](https://herdr.dev/tui/docs/agent-automation/).
