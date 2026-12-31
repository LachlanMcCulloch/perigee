# Perigee
*Words worth returning to.*

Perigee is a self-hosted vocabulary companion for people who read with KOReader. Capture a word in a book, revisit it on your phone, and keep each meaning on its own review schedule. BookOrbit enrichment is optional. This is an independent community project.

**Pre-alpha design and engineering scaffold.** There is no installable app or plugin yet. All features in the [product brief](PRD.md) are targets. Open the [interactive prototype](docs/prototype.html) or [design studies](docs/directions.html) locally in a browser. Examples are fictional.

Start with the [orchestrator handover](HANDOVER.md), [approved design](DESIGN.md) and [motion specification](MOTION.md).

## Run the feasibility checks
Use Node 24, npm and Python 3 with SQLite. Run `npm ci` then `npm test`. Open tests/browser.html locally after installation to inspect the browser replay. No service, reader data or network account is needed to run the tests.

## Start contributing
Read [AGENTS](AGENTS.md), [orchestration](ORCHESTRATOR.md), [current state](PROGRESS.md), [roadmap](ROADMAP.md) and [queue](TASKS.md). See [research](docs/RESEARCH.md) for evidence and remaining device checks. [Issues](https://github.com/LachlanMcCulloch/perigee/issues) track release gates.

Licensed under [AGPLv3](LICENSE). Third-party data, libraries and fonts retain their own terms.
