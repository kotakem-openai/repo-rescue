# Repo Rescue

Repo Rescue turns verification of AI-written code into a visual mission. A
Patch Bot travels through **Intent**, **Tests**, **Risk**, and **Rollback** while
every result stays traceable to a deterministic evidence artifact.

The bundled demo starts with an incomplete dark-mode patch: the toggle works,
but the choice disappears after reload and no reload test exists. The corrected
patch stores the preference and proves restoration with a fresh controller
instance.

## Run the visual demo

Requirements: Node.js 20+ and npm.

```bash
npm install
npm run dev
```

Open `http://127.0.0.1:4173`. The first scan is intentionally blocked. Click
**Rerun mission** to watch Patch Bot traverse the checkpoints and clear the
corrected 100-point scan. **First scan** and **Fixed scan** also switch states
directly.

The dashboard is responsive and honors `prefers-reduced-motion`.

## Prove both scans from evidence

The reliable hackathon path is completely local and uses the deterministic
fixture reporter:

```bash
npm run demo:fail
npm run demo:pass
# Or run both in sequence:
node scripts/run-demo.mjs
```

Each scan creates a disposable git repository under `work/`, commits the chosen
demo variant, runs the collector, builds a report, and validates the report
against `schemas/rescue-report.schema.json`.

Expected result:

```text
SCAN 1 · INCOMPLETE  → MISSION BLOCKED
SCAN 2 · CORRECTED   → MISSION CLEARED · 100/100
```

Generated evidence and reports are written to `outputs/`. Re-running the
fixture path produces byte-identical evidence.

## Use the GPT-5.6 judge

An authenticated Codex CLI can replace the fixture judgment with the real
schema-constrained model path:

```bash
node scripts/run-demo.mjs --reporter codex
```

The generator invokes:

```text
codex exec --model gpt-5.6 --sandbox read-only --ephemeral \
  --output-schema <temporary-strict-response-schema>
```

Codex receives the mission intent and the collector JSON, not permission to edit
the repository. The response schema is derived from the canonical schema for
Structured Outputs compatibility. Optional nulls are removed, then the candidate
is promoted only after the canonical JSON Schema and evidence-aware semantic
validation both pass.

To visualize generated reports through the dashboard's runtime bridge:

```bash
node scripts/run-demo.mjs --output-dir app/public/reports
npm run dev
```

Then open either:

- `http://127.0.0.1:4173/?report=/reports/failed-report.json`
- `http://127.0.0.1:4173/?report=/reports/passed-report.json`

An invalid runtime report fails closed and the UI falls back to its built-in
fixtures.

## Evidence pipeline

```text
mission.json
    │
    ▼
collect-evidence.mjs
    ├── git diff + changed files
    ├── dependency manifest changes
    ├── test output
    ├── lint output
    └── reverse-apply rollback check
    │
    ▼
generate-report.mjs ── GPT-5.6 or deterministic demo fixture
    │
    ▼
validate-report.mjs ── Draft 2020-12 JSON Schema + semantic invariants
    │
    ▼
React dashboard
```

The critical invariant is enforced three times—in the repo-local skill, JSON
Schema, and semantic validator:

> A requirement cannot be `passed` without directly relevant `code` or `test`
> evidence.

The validator also requires all four unique checkpoints, all five evidence-log
kinds, Bug cards for every non-passed requirement, valid cross-references,
derived summary counts, and a verified rollback before a 100-point Mission
Cleared result.

## Useful commands

```bash
npm run build                       # Type-check and build the dashboard
npm test                            # End-to-end pipeline + negative schema test
npm run rescue:collect -- --help    # Collector options
npm run rescue:report -- --help     # Fixture and GPT-5.6 report options
npm run rescue:validate -- --help   # Schema/semantic validator options
node scripts/run-demo.mjs --help    # Complete demo runner
```

## Project layout

```text
.agents/skills/repo-rescue/   Repo-local Codex Skill and UI metadata
app/                          React + TypeScript mission dashboard
demo-repo/                    Baseline, incomplete, and corrected dark mode
schemas/                      Rescue report JSON Schema
scripts/                      Collector, judge, validator, demo runner, tests
outputs/                      Generated audit artifacts (gitignored)
work/                         Disposable demo git repositories (gitignored)
```

Repo Rescue deliberately has no database, authentication, external application
service, or 3D runtime. The fixture demo runs offline; only the optional Codex
judge requires the Codex CLI.
