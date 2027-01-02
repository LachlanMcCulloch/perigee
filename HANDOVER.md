# Perigee implementation handover

**Implementation checkpoint.** The initial assignments below describe the original handover at f7a2e88. Read [PROGRESS.md](PROGRESS.md) for current evidence and outstanding work before dispatching. Start a clean synthetic verification using [README.md](README.md). No production rollout, live migration, pilot or publication is authorised.

## Current handoff

The web app, server, local dictionary, scheduler, SQLite migration journal and plugin now have implementations. The next device-dependent milestone is the private capture pilot. Use [device checks](docs/DEVICE-CHECKS.md) with explicit approval and synthetic accounts. Keep the server behind a trusted HTTPS endpoint. Preserve the original device and database until recovery is verified. Release polish is still subject to Design 3.

## Original handover

## Launch prompt

> Implement Perigee. Read AGENTS.md, ORCHESTRATOR.md and PROGRESS.md, then use HANDOVER.md for the first assignments. Start with 1A if it is still open. I authorise delegation to up to three concurrent, narrowly scoped subagents where supported. Choose economical models for routine work. Verify and integrate each slice, checkpoint progress and continue through unblocked work. Follow DESIGN.md and MOTION.md for the approved prototype. Keep private data out of the repository. Ask before live deployment, live migration, destructive operations, release publication or outreach. Return evidence, blockers and the next resume point.

## First session

1. Inspect the branch and working tree. Preserve existing work. Run the baseline in [README.md](README.md). The root build skips missing scripts, so verify actual workspace outputs as they are added.
2. Read [API](API.md), [database](DATABASE.md) and [sync](SYNC.md) together. The coordinator owns 1A under [issue 1](https://github.com/LachlanMcCulloch/perigee/issues/1). Publish executable versioned schemas, two synthetic readers and devices, a capture with and without context, a review event, an acknowledgement and an opaque cursor. Include invalid versions, unknown fields, duplicate IDs and cross-owner references. Separate payload validation from server authorisation.
3. Require passing schema tests and a strict type check. Record the contract revision, commands and results in [PROGRESS.md](PROGRESS.md). Give workers that exact revision. Coordinate dependency changes centrally.

## Assignment queue

| Slice | Start after | Exclusive paths | First acceptance evidence |
|---|---|---|---|
| 1A · Contracts | Baseline | packages/shared, tests/contracts | Valid fixture round trips and invalid input rejection |
| 1B · Identity and storage | 1A | apps/server, tests/server | Migrate empty SQLite, bootstrap once and deny cross-reader access |
| 2A · Dictionary | 1A | packages/dictionary, tests/dictionary | Local fixture resolves multiple senses and preserves original forms |
| 3A · Scheduling | 1A | packages/scheduling, tests/scheduling | Deterministic replay, undo and free practice isolation |
| 1C · Web shell | 1A and free slot | apps/web, tests/web | Both themes, responsive navigation, keyboard and touch review against fixtures |
| 4A · Plugin queue | 1A and free slot | plugins/perigee.koplugin, tests/plugin | Simulated disconnect, restart and lost acknowledgement without duplicate capture |
| 2B · Import | 1B and 2A | apps/server/import, tests/imports | Validate snapshot, preserve backup and import twice without duplicating occurrences |

Release the 1B server path before assigning 2B. Keep initial reducer work independent of the full learning gate. Issue 3 also requires dictionary fixtures and integrated UI. Coordinate the first end-to-end synthetic capture, review, restart and replay before considering the private pilot.

## Remaining gates

Use [TASKS.md](TASKS.md) and [ROADMAP.md](ROADMAP.md) for cumulative acceptance. Review [research gaps](docs/RESEARCH.md) before relying on device hooks, server APIs or dictionary licences. Preserve outbound-only device networking. The first private pilot targets v0.4 subject to explicit approval. Physical device validation and final visual polish remain open. No live deployment is part of this handover.
