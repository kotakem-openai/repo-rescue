---
name: repo-rescue
description: Verify an AI-written code change against its stated intent using deterministic repository evidence and produce a schema-valid Repo Rescue report. Use when asked to scan, verify, rescue, or re-check a patch; assess whether requirements are implemented; or generate a visual mission report covering intent, tests, risk, and rollback.
---

# Repo Rescue

Turn patch verification into four evidence-backed checkpoints: Intent, Tests,
Risk, and Rollback. Collect facts first, ask GPT-5.6 to compare those facts with
the requested behavior, then validate the result before showing it.

## Workflow

1. Locate the repository root and confirm the objective, requirements, and base
   ref. Do not infer requirements from the diff when an explicit objective is
   available.
2. Run `node scripts/collect-evidence.mjs` from the Repo Rescue project root.
   Pass the target repository, base ref, test command, lint command, and output
   path explicitly. Preserve the raw evidence JSON as an audit artifact.
3. Inspect collection failures. Treat a missing command, non-zero test or lint
   result, unreadable diff, or unverifiable rollback as evidence, never as a
   reason to silently omit a checkpoint.
4. Run `node scripts/generate-report.mjs` with the objective, requirements,
   evidence file, schema, and output path. Keep the model fixed to `gpt-5.6`.
5. Run `node scripts/validate-report.mjs` with both the generated report and the
   original collector evidence. Return the report only after JSON Schema,
   semantic, and collector-binding validation succeed.
6. If the patch changes, repeat collection from scratch. Never reuse old command
   output or manually promote a previous status.

Use `node scripts/run-demo.mjs --help` for the bundled failing and passing demo.

## Verification rules

- Mark a requirement `passed` only when at least one cited evidence item is
  `code` or `test` and directly demonstrates the requested behavior.
- Treat names, comments, commit messages, plans, and model assertions as intent,
  not implementation evidence.
- Use `warning` when evidence is relevant but incomplete or indirect.
- Use `failed` when evidence contradicts the requirement or a required check
  fails.
- Cite file and line locations when the collected diff provides them.
- Keep failed and unverified requirements visible as Bug cards.
- Derive checkpoint status and score from requirement and command outcomes.
- Require a concrete rollback strategy and a successful reverse-apply check (or
  equivalent reproducible command) before passing Rollback.
- Never edit source code while scanning. Report the smallest actionable fix and
  let the user or Codex change the patch before rerunning.

## Output contract

Write one JSON object conforming to
`schemas/rescue-report.schema.json`. Do not add prose, Markdown fences, or
undeclared fields. Preserve evidence identifiers so every requirement and
checkpoint can be traced back to the collector output.
