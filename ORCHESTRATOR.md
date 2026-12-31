# Orchestration runbook
## Start or resume
Inspect git status, current branch, PROGRESS.md and open issue for the next unblocked slice. Preserve unrelated changes. Recover existing assignments before dispatch. Compare actual tools and available models against the plan. Use authorised subagents when supported, otherwise execute the same queue sequentially. Do not claim savings or a known remaining quota without telemetry.

## Dispatch budget
Use a capable coordinator at medium reasoning. Start with at most three concurrent workers, fewer when tasks overlap or usage is constrained. Use the cheapest suitable available model for routine tests, scaffolds and docs. Use a smaller coding model for isolated modules. Reserve a capable model for contracts, OIDC, privacy, conflict handling and integration. Escalate after two failed attempts with a minimal reproduction. Use focused high reasoning for critical review. Never send the whole conversation to workers.
Give each worker a separate worktree or exclusive paths and a small contract. Only the coordinator edits the lockfile, shared schema, migrations index, execution tracker and release configuration. Workers request dependency changes. Stop duplicate work. Merge small changes one at a time and run affected tests before assigning dependent work.

## Initial parallel plan
1. Coordinator owns slice 1A under issue 1. See [HANDOVER.md](HANDOVER.md) for path assignments and evidence. Define shared schemas for reader, capture, event, acknowledgement and cursor. Publish synthetic fixture pairs and negative cases. Pin API and SQLite revision together.
2. When 1A passes, dispatch 1B server identity and owner-scoped storage, 2A dictionary fixtures and local lookup adapter, 3A pure scheduling reducer. Each must consume shared contracts. Use the tests directory only through an assigned subfolder. Keep migrations with 1B.
3. Move freed slots to plugin queue and simulated network (4A), UI shell using approved DESIGN.md and MOTION.md (1C), and import mapping (2B). Coordinate server ingestion after 1B. Demonstrate one synthetic lookup through to persistent review before requesting a pilot.
4. Follow TASKS.md for remaining prerequisites. Parallelise sync, enrichment and operations behind stable interfaces. Treat ROADMAP.md as cumulative release checks. Never close a gate until its acceptance evidence is recorded.

## Worker brief
Provide ID, goal, allowed paths, excluded paths, exact contract revision, fixtures, tests, acceptance conditions, budget and stopping rule. Return changed paths, command results, unresolved risks and commit reference in under 200 words. Do not recursively delegate.
## Checkpoint
After each result record status, evidence, next dependency and owner. Stop dispatch early when reported usage is tight. Without usage telemetry checkpoint each completed slice and avoid speculative reviews. Preserve unfinished branches and write a short continuation prompt. Seek decisions only for genuine blockers, scope changes, protected actions and DESIGN.md approvals. Continue independent tasks while visuals await review.
