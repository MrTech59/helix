# Agent Teamwork Setup & Workflows

**Agent Teamwork** lets you orchestrate multiple specialized AI agents on a single goal—routing planning, implementation, testing, and code review to the models and ACP harnesses best suited for each role.

![Teamwork Setup panel](media/shot-teamwork-setup.png)

---

## Enabling Agent Teamwork

You can start a Teamwork run in two ways:
1. Click the **Enable agent teamwork** (`Users`) toggle in the chat composer to activate the **Teamwork** pill.
2. Type `/team [goal]` in the composer to enable Teamwork and open the role roster.

---

## Configuring Roles & Multi-Model Routing

Click the **Configure team setup** chevron next to the **Teamwork** pill to open **Teamwork Setup**. By default, Helix provides four roles:

| Role | Default Purpose |
|---|---|
| **Planner** | Decomposes the goal into a clear DAG of tasks with dependencies, acceptance criteria, and role assignments. |
| **Implementer** | Implements the assigned task cleanly, following existing patterns and adding tests. |
| **Tester** | Runs tests, typechecks, and verification commands; reports `needs_rework` with concrete details if anything fails. |
| **Reviewer** | Reviews changes for correctness, edge cases, and adherence to acceptance criteria. |

For **each role**, you can customize:
- **ACP Agent Connection**: Mix and match different harnesses (for example, Antigravity or Claude Code as Planner/Reviewer, Codex or OMP as Implementer).
- **Model & Reasoning Effort**: Override `configOptions` per role so fast models handle routine work while frontier models handle architecture and review.
- **Role Instructions**: Tailor system guidance for your repository's conventions.
- **Custom Roles**: Add, reorder, or remove roles, or click **Generate Team** to have Helix generate a role roster for your goal.

### Saving Reusable Team Presets
Click **Save Preset** in **Teamwork Setup** to save your role roster and execution settings. Saved teams appear in the **Saved Teams** dropdown on the composer pill for one-click reuse across sessions.

---

## Execution Controls

In **Teamwork Setup**, tune how the run executes:
- **Max parallel**: Maximum number of independent DAG tasks that can run concurrently.
- **Max retries**: How many times a failed or `needs_rework` task can be retried automatically.
- **Auto-run plan**: Automatically start executing tasks after the Planner publishes the DAG, or pause for manual **Plan Approval**.
- **Auto-approve worker tool calls after Plan Approval**: Automatically approve worker tool calls once you approve the plan, ideal for unattended or headless runs.

---

## Monitoring the Teamwork Drawer

![Teamwork drawer DAG board](media/shot-teamwork-drawer-dag.png)

During a Teamwork run, open the **Teamwork** drawer to inspect progress across three tabs:

1. **Board**:
   - Displays the visual **DAG** (`TeamworkDagGraph`) of tasks and their dependency edges.
   - Shows live status badges (`pending`, `running`, `completed`, `needs_rework`, `failed`, `skipped`).
   - Lets you approve the plan, add or edit tasks, **Retry**, **Skip**, or **Merge Worktree** directly from the board.
2. **Workers**:
   - Streams live output from active worker sessions (`TeamworkWorkerStream`), including tool calls and progress updates.
   - Click through to open any worker's full session.
3. **Feed**:
   - Shows the shared message board (`teamwork_post_note`) with handoff summaries, rework feedback, and artifact references.

---

## How Workers Coordinate (MCP Tools & Git Worktrees)

Helix exposes a built-in Teamwork MCP server to participating agents with tools including:
- `teamwork_get_board` — Read the current run, task DAG, and board notes.
- `teamwork_upsert_tasks` — Create or update tasks and dependencies.
- `teamwork_post_note` — Post handoff notes and findings to the shared board.
- `teamwork_update_task_progress` — Report incremental progress.
- `teamwork_report_task_result` — Mark a task `completed`, `needs_rework` (targeting a specific task with feedback), or `failed`.
- `teamwork_retry_task`, `teamwork_skip_task`, `teamwork_cancel_run`, `teamwork_update_run_config`, and `teamwork_get_worker_messages`.

When git worktrees are enabled for tasks, each worker operates in its own isolated worktree branch so parallel edits never collide, and you can merge completed worktrees from the **Board** or review diffs in the **Changes** panel.

### Demo Video
- **Multi-Model Agent Teamwork**: `media/demo-agent-teamwork.mp4` (Poster: `media/demo-agent-teamwork-poster.png`)
