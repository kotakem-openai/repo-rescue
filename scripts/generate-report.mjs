#!/usr/bin/env node

import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  rm,
} from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import {
  errorMessage,
  isoTimestamp,
  parseArgs,
  printCliError,
  readJson,
  requireArgs,
  runProcess,
  writeJsonAtomic,
} from "./lib.mjs";
import {
  DEFAULT_SCHEMA_PATH,
  validateReportDocument,
} from "./validate-report.mjs";

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));

const HELP = `Repo Rescue report generator

Usage (GPT-5.6):
  node scripts/generate-report.mjs --evidence <evidence.json> \\
    --output <report.json> [--schema <schema.json>]

Reliable offline demo fixture:
  node scripts/generate-report.mjs --evidence <evidence.json> \\
    --output <report.json> --fixture <incomplete|corrected>

Intent overrides (normally read from the evidence file):
  --objective <text>
  --requirement <ID:text>      Repeat for each requirement
  --mission <mission.json>

Codex options:
  --codex-bin <path>           Codex executable (default: codex)
  --timeout <seconds>          Codex timeout (default: 600)
  --print-prompt               Print the prompt and exit without invoking Codex

Common:
  --schema <schema.json>       Default: schemas/rescue-report.schema.json
  --generated-at <ISO time>    Override mission timestamp for fixtures
  -h, --help                   Show this help

The normal path invokes:
  codex exec --model gpt-5.6 --sandbox read-only --output-schema <schema> ...

The candidate is written to a temporary file and promoted to --output only
after JSON Schema and semantic validation both pass.
`;

function requirementOverrides(values = []) {
  return values.map((value, index) => {
    const separator = value.indexOf(":");
    if (separator === -1) {
      return { id: `REQ-${index + 1}`, text: value.trim() };
    }
    return {
      id: value.slice(0, separator).trim(),
      text: value.slice(separator + 1).trim(),
    };
  });
}

function missionFromEvidence(evidence, missionOverride, args) {
  const overrides = requirementOverrides(args.requirement);
  const intent = missionOverride ?? evidence.intent ?? {};
  const requirements = overrides.length > 0 ? overrides : intent.requirements;
  const objective = args.objective ?? intent.objective;
  if (!objective) {
    throw new Error("No objective found; pass --objective or collect with --mission");
  }
  if (!Array.isArray(requirements) || requirements.length === 0) {
    throw new Error("No requirements found; pass --requirement or collect with --mission");
  }
  return {
    id: intent.id ?? "dark-mode-persistence",
    title: intent.title ?? "Operation: Midnight Memory",
    objective,
    requirements,
  };
}

function evidenceItem(id, type, source, detail, location) {
  return {
    id,
    type,
    source,
    detail,
    ...(location ? { location } : {}),
  };
}

function outputSummary(result, success, failure) {
  const meaningful = `${result.stdout ?? ""}\n${result.stderr ?? ""}`
    .trim()
    .split("\n")
    .filter(Boolean)
    .filter((line) => !line.startsWith("npm warn Unknown env config"))
    .slice(-2)
    .join(" ");
  return result.status === "passed"
    ? `${success}${meaningful ? ` ${meaningful}` : ""}`
    : `${failure}${meaningful ? ` ${meaningful}` : ""}`;
}

function addedLinesForFile(diff, relativePath) {
  const sections = diff.split(/(?=^diff --git )/m);
  const prefix = `diff --git a/${relativePath} b/${relativePath}`;
  const section = sections.find((candidate) => candidate.startsWith(prefix)) ?? "";
  return section
    .split("\n")
    .filter((line) => line.startsWith("+") && !line.startsWith("+++"))
    .map((line) => line.slice(1))
    .join("\n");
}

function addedLineLocation(diff, relativePath, pattern = /./) {
  const sections = diff.split(/(?=^diff --git )/m);
  const prefix = `diff --git a/${relativePath} b/${relativePath}`;
  const section = sections.find((candidate) => candidate.startsWith(prefix)) ?? "";
  let newLine = null;
  for (const line of section.split("\n")) {
    const hunk = line.match(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/);
    if (hunk) {
      newLine = Number.parseInt(hunk[1], 10);
      continue;
    }
    if (newLine === null || line.startsWith("\\")) {
      continue;
    }
    if (line.startsWith("+") && !line.startsWith("+++")) {
      if (pattern.test(line.slice(1))) {
        return `${relativePath}:${newLine}`;
      }
      newLine += 1;
    } else if (!line.startsWith("-")) {
      newLine += 1;
    }
  }
  return relativePath;
}

export function detectDemoScenario(evidence) {
  const themeAdditions = addedLinesForFile(evidence.git.diff, "src/theme.js");
  const testAdditions = addedLinesForFile(evidence.git.diff, "tests/theme.test.mjs");
  const controllerCreations = testAdditions.match(/\bcreateThemeController\s*\(/g)?.length ?? 0;
  const signals = {
    storageRead: /\bgetItem\s*\(/.test(themeAdditions),
    storageWrite: /\bsetItem\s*\(/.test(themeAdditions),
    reloadTest:
      /\b(reload|remount|new page)\b/i.test(testAdditions)
      && controllerCreations >= 2,
    testsPassed: evidence.commands.test.status === "passed",
  };
  return {
    scenario: Object.values(signals).every(Boolean) ? "corrected" : "incomplete",
    signals,
  };
}

function fixtureReport({ evidence, mission, scenario, generatedAt, evidencePath }) {
  const detected = detectDemoScenario(evidence);
  if (detected.scenario !== scenario) {
    const details = Object.entries(detected.signals)
      .map(([name, present]) => `${name}=${present}`)
      .join(", ");
    throw new Error(
      `Fixture scenario mismatch: requested ${scenario}, evidence is ${detected.scenario} (${details})`,
    );
  }
  const corrected = detected.scenario === "corrected";
  const testPassed = evidence.commands.test.status === "passed";
  const lintPassed = evidence.commands.lint.status === "passed";
  const rollbackPassed = evidence.rollback.status === "passed" && evidence.rollback.verified;
  const changedPaths = evidence.git.changedFiles.map((entry) => entry.path);
  const themePath = changedPaths.includes("src/theme.js") ? "src/theme.js" : changedPaths[0];
  const testPath = changedPaths.includes("tests/theme.test.mjs")
    ? "tests/theme.test.mjs"
    : changedPaths.find((filePath) => filePath.includes("test"));
  const themeLocation = addedLineLocation(evidence.git.diff, themePath);
  const toggleLocation = addedLineLocation(
    evidence.git.diff,
    themePath,
    /theme\s*=\s*theme\s*===/,
  );
  const persistLocation = addedLineLocation(evidence.git.diff, themePath, /\bsetItem\s*\(/);
  const restoreLocation = addedLineLocation(evidence.git.diff, themePath, /\bgetItem\s*\(/);
  const testLocation = addedLineLocation(evidence.git.diff, testPath, /\btest\s*\(/);
  const reloadTestLocation = addedLineLocation(
    evidence.git.diff,
    testPath,
    /\b(reload|reloaded|remount)\b/i,
  );
  const diffSource = evidence.git.command;
  const testSource = evidence.commands.test.command || "test command not configured";
  const requirements = mission.requirements.map((requirement, index) => {
    const ordinal = index + 1;
    if (ordinal === 1) {
      return {
        id: requirement.id,
        text: requirement.text,
        status: "passed",
        reason: "The controller changes the active theme immediately and the interaction test passes.",
        evidence: [
          evidenceItem(
            "EV-CODE-TOGGLE",
            "code",
            diffSource,
            "The patch adds a stateful light/dark toggle and calls the view update callback.",
            toggleLocation,
          ),
          evidenceItem(
            "EV-TEST-TOGGLE",
            "test",
            testSource,
            corrected
              ? "The reload test toggles the first page from light to dark."
              : "The in-session toggle test passes for dark and light transitions.",
            testLocation,
          ),
        ],
      };
    }
    if (ordinal === 2) {
      return corrected
        ? {
          id: requirement.id,
          text: requirement.text,
          status: "passed",
          reason: "The selected theme is written through the supplied localStorage-compatible interface.",
          evidence: [
            evidenceItem(
              "EV-CODE-PERSIST",
              "code",
              diffSource,
              "storeTheme calls storage.setItem with the stable theme key after each toggle.",
              persistLocation,
            ),
          ],
        }
        : {
          id: requirement.id,
          text: requirement.text,
          status: "failed",
          reason: "The patch keeps theme only in memory and contains no storage write.",
          evidence: [
            evidenceItem(
              "EV-DIFF-NO-PERSIST",
              "diff",
              diffSource,
              "The entire implementation diff has no localStorage-compatible getItem or setItem call.",
              themeLocation,
            ),
          ],
        };
    }
    if (ordinal === 3) {
      return corrected
        ? {
          id: requirement.id,
          text: requirement.text,
          status: "passed",
          reason: "Controller initialization reads and validates the stored theme.",
          evidence: [
            evidenceItem(
              "EV-CODE-RESTORE",
              "code",
              diffSource,
              "readStoredTheme calls storage.getItem and safely restores light or dark.",
              restoreLocation,
            ),
            evidenceItem(
              "EV-TEST-RESTORE",
              "test",
              testSource,
              "A second controller instance using the same storage restores dark mode.",
              reloadTestLocation,
            ),
          ],
        }
        : {
          id: requirement.id,
          text: requirement.text,
          status: "failed",
          reason: "Every controller instance initializes to light, so a reload loses the chosen theme.",
          evidence: [
            evidenceItem(
              "EV-DIFF-RESET",
              "diff",
              diffSource,
              "createThemeController initializes its local theme variable to light on every call.",
              themeLocation,
            ),
          ],
        };
    }
    if (ordinal === 4) {
      return corrected && testPassed
        ? {
          id: requirement.id,
          text: requirement.text,
          status: "passed",
          reason: "The automated test creates a fresh controller and asserts that dark mode is restored.",
          evidence: [
            evidenceItem(
              "EV-TEST-RELOAD",
              "test",
              testSource,
              "The selected theme survives a simulated page reload test.",
              reloadTestLocation,
            ),
          ],
        }
        : {
          id: requirement.id,
          text: requirement.text,
          status: "failed",
          reason: testPassed
            ? "The green test covers only an in-session toggle; it never constructs a reloaded page."
            : "The collected test command failed and provides no reload proof.",
          evidence: [
            evidenceItem(
              "EV-TEST-NO-RELOAD",
              "test",
              testSource,
              testPassed
                ? "Tests pass, but the collected test source and output contain no reload restoration assertion."
                : "The test command did not complete successfully.",
              testLocation,
            ),
          ],
        };
    }
    return {
      id: requirement.id,
      text: requirement.text,
      status: "warning",
      reason: "The deterministic fixture has no scenario-specific rule for this requirement.",
      evidence: [],
    };
  });

  const verifiedRequirements = requirements.filter((requirement) => requirement.status === "passed").length;
  const allRequirementsPassed = verifiedRequirements === requirements.length;
  const cleared = allRequirementsPassed && testPassed && lintPassed && rollbackPassed;
  const status = cleared ? "passed" : "failed";
  const score = cleared ? 100 : Math.min(99, Math.round((verifiedRequirements / requirements.length) * 70 + 18));
  const rollbackEvidenceId = "LOG-ROLLBACK";
  const intentEvidenceIds = requirements
    .flatMap((requirement) => requirement.evidence)
    .filter((entry) => entry.type === "code" || entry.type === "diff")
    .map((entry) => entry.id);
  const testEvidenceIds = requirements
    .flatMap((requirement) => requirement.evidence)
    .filter((entry) => entry.type === "test")
    .map((entry) => entry.id);

  const bugs = requirements
    .filter((requirement) => requirement.status !== "passed")
    .map((requirement, index) => ({
      id: `BUG-${index + 1}`,
      title: index === 0 ? "Theme forgets its mission" : `Requirement ${requirement.id} unverified`,
      severity: index === 0 ? "high" : "medium",
      description: requirement.reason,
      requirementId: requirement.id,
      fixHint: requirement.id === mission.requirements[1]?.id
        ? "Read and write the selected theme through localStorage using a stable key."
        : "Add a reload test that creates a fresh controller with the same persisted storage.",
    }));

  return {
    schemaVersion: "1.0.0",
    reportSource: "fixture",
    mission: {
      id: mission.id,
      title: mission.title,
      objective: mission.objective,
      repository: evidence.repository.name,
      baseRef: evidence.repository.baseRef,
      headRef: evidence.repository.headRef,
      generatedAt,
      model: "fixture",
    },
    summary: {
      status,
      score,
      verifiedRequirements,
      totalRequirements: requirements.length,
    },
    requirements,
    checkpoints: [
      {
        id: "intent",
        label: "Intent",
        status: allRequirementsPassed ? "passed" : "failed",
        summary: allRequirementsPassed
          ? "Every requested behavior maps to direct implementation evidence."
          : `${requirements.length - verifiedRequirements} requirement(s) lack direct implementation proof.`,
        evidenceIds: intentEvidenceIds,
      },
      {
        id: "tests",
        label: "Tests",
        status: corrected && testPassed ? "passed" : "failed",
        summary: corrected && testPassed
          ? "The suite proves the theme survives a fresh page controller."
          : "The suite is green but covers only the current page session.",
        evidenceIds: testEvidenceIds,
      },
      {
        id: "risk",
        label: "Risk",
        status: corrected && lintPassed ? "passed" : "warning",
        summary: corrected
          ? "Storage access is guarded and reload behavior has regression coverage."
          : "Reload silently resets user preference to light mode.",
        evidenceIds: corrected ? ["EV-CODE-RESTORE", "EV-TEST-RELOAD"] : ["EV-DIFF-RESET"],
      },
      {
        id: "rollback",
        label: "Rollback",
        status: rollbackPassed ? "passed" : "failed",
        summary: rollbackPassed
          ? "The exact patch passes a read-only reverse-apply check."
          : "The patch cannot be cleanly reverse-applied.",
        evidenceIds: [rollbackEvidenceId],
      },
    ],
    bugs,
    risks: [
      {
        id: "RISK-1",
        title: corrected ? "Storage may be unavailable" : "Preference regression",
        severity: corrected ? "low" : "high",
        description: corrected
          ? "Privacy settings can deny browser storage access."
          : "A green toggle test masks that every reload resets the user's choice.",
        mitigation: corrected
          ? "Guard storage access and retain the safe light-mode fallback."
          : "Persist the theme and make reload restoration a required test.",
      },
    ],
    evidenceLog: [
      {
        id: "LOG-DIFF",
        kind: "diff",
        command: evidence.git.command,
        status: evidence.git.status,
        summary: corrected
          ? `${evidence.git.changedFiles.length} changed file(s); storage read, write, and reload test found.`
          : `${evidence.git.changedFiles.length} changed file(s); no storage read or write found.`,
        artifact: `${evidencePath}#/git/diff`,
      },
      {
        id: "LOG-DEPENDENCY",
        kind: "dependency",
        command: evidence.dependencies.command,
        status: evidence.dependencies.status,
        summary: evidence.dependencies.summary,
        artifact: `${evidencePath}#/dependencies`,
      },
      {
        id: "LOG-TEST",
        kind: "test",
        command: evidence.commands.test.command || "(not configured)",
        status: evidence.commands.test.status,
        summary: corrected && testPassed
          ? outputSummary(
            evidence.commands.test,
            "Reload restoration test passed.",
            "Test command failed.",
          )
          : "The command is green, but no test proves restoration after a new page load.",
        artifact: `${evidencePath}#/commands/test`,
      },
      {
        id: "LOG-LINT",
        kind: "lint",
        command: evidence.commands.lint.command || "(not configured)",
        status: evidence.commands.lint.status,
        summary: outputSummary(
          evidence.commands.lint,
          "Lint completed successfully.",
          "Lint did not complete successfully.",
        ),
        artifact: `${evidencePath}#/commands/lint`,
      },
      {
        id: rollbackEvidenceId,
        kind: "rollback",
        command: evidence.rollback.command,
        status: evidence.rollback.status,
        summary: evidence.rollback.notes,
        artifact: `${evidencePath}#/rollback`,
      },
    ],
    rollback: {
      status: evidence.rollback.status,
      strategy: evidence.rollback.strategy,
      command: evidence.rollback.command,
      verified: evidence.rollback.verified,
      notes: evidence.rollback.notes,
    },
  };
}

function buildPrompt({ evidence, mission, schemaPath }) {
  return `You are the verification engine for Repo Rescue.

Return exactly one JSON object matching the supplied output schema. Do not emit
Markdown or commentary. The report must use reportSource "codex", model
"gpt-5.6", schemaVersion "1.0.0", and exactly four checkpoints with ids intent,
tests, risk, and rollback.

Mission objective:
${mission.objective}

Requirements:
${mission.requirements.map((requirement) => `- ${requirement.id}: ${requirement.text}`).join("\n")}

Copy these mission identity fields literally (repository is the short name, not
the filesystem root):
${JSON.stringify({
  repository: evidence.repository.name,
  baseRef: evidence.repository.baseRef,
  headRef: evidence.repository.headRef,
  generatedAt: evidence.collectedAt,
}, null, 2)}

Use these exact command/status pairs for the five evidence-log entries, and use
the rollback pair for the top-level rollback object as well:
${JSON.stringify({
  diff: { command: evidence.git.command, status: evidence.git.status },
  dependency: {
    command: evidence.dependencies.command,
    status: evidence.dependencies.status,
  },
  test: {
    command: evidence.commands.test.command || "(not configured)",
    status: evidence.commands.test.status,
  },
  lint: {
    command: evidence.commands.lint.command || "(not configured)",
    status: evidence.commands.lint.status,
  },
  rollback: {
    command: evidence.rollback.command,
    status: evidence.rollback.status,
    verified: evidence.rollback.verified,
  },
}, null, 2)}

Deterministic evidence:
${JSON.stringify(evidence, null, 2)}

Verification policy:
- Use only the deterministic evidence above. Do not inspect or edit the repository.
- Never mark a requirement passed unless its embedded evidence array contains a
  directly relevant code or test item. Names, comments, plans, model assertions,
  and a green unrelated test are not verification.
- A passing command proves only the behavior its collected test actually covers.
- Every failed or warning requirement must have a Bug card referencing it.
- Cite stable evidence ids. Checkpoint evidenceIds must refer to embedded
  requirement evidence or evidence-log ids.
- Copy repository, baseRef, headRef, generatedAt, objective, requirements, and
  evidence-log commands/statuses exactly from the collector evidence.
- The evidence log must cover diff, dependency, test, lint, and rollback. Its
  status records whether collection/check execution succeeded; missing semantic
  coverage belongs in requirement and checkpoint status instead.
- Rollback passes only when reverseApplyCheck passed and a concrete command exists.
- score 100 and summary.status passed are allowed only when all requirements,
  checkpoints, required command evidence, and rollback pass. Otherwise score
  must be below 100.
- Keep fixes small and actionable. State uncertainty as warning or failed, never
  invent proof.

The CLI independently constrains output with:
${schemaPath}
`;
}

const CODEX_SCHEMA_KEYWORDS = new Set([
  "$defs",
  "$ref",
  "type",
  "properties",
  "required",
  "items",
  "additionalProperties",
  "enum",
  "const",
  "anyOf",
  "description",
  "title",
]);

function nullableSchema(schema) {
  if (schema.anyOf) {
    return {
      anyOf: [...schema.anyOf, { type: "null" }],
    };
  }
  return {
    anyOf: [schema, { type: "null" }],
  };
}

export function makeCodexOutputSchema(canonicalSchema) {
  function inferredType(node) {
    const values = node.enum ?? (Object.hasOwn(node, "const") ? [node.const] : []);
    if (values.length === 0) {
      return undefined;
    }
    const types = new Set(values.map((value) => {
      if (value === null) return "null";
      if (Number.isInteger(value)) return "integer";
      if (typeof value === "number") return "number";
      if (Array.isArray(value)) return "array";
      return typeof value;
    }));
    return types.size === 1 ? [...types][0] : undefined;
  }

  function transform(node) {
    if (Array.isArray(node)) {
      return node.map(transform);
    }
    if (!node || typeof node !== "object") {
      return node;
    }

    const transformed = {};
    for (const [key, value] of Object.entries(node)) {
      if (!CODEX_SCHEMA_KEYWORDS.has(key)) {
        continue;
      }
      if (key === "properties" || key === "$defs") {
        continue;
      }
      transformed[key] = transform(value);
    }
    transformed.type ??= inferredType(node);

    if (node.$defs) {
      transformed.$defs = Object.fromEntries(
        Object.entries(node.$defs).map(([name, schema]) => [name, transform(schema)]),
      );
    }
    if (node.properties) {
      const originallyRequired = new Set(node.required ?? []);
      transformed.properties = Object.fromEntries(
        Object.entries(node.properties).map(([name, schema]) => {
          const propertySchema = transform(schema);
          return [
            name,
            originallyRequired.has(name) ? propertySchema : nullableSchema(propertySchema),
          ];
        }),
      );
      transformed.required = Object.keys(node.properties);
      transformed.additionalProperties = false;
    }
    return transformed;
  }

  return transform(canonicalSchema);
}

export function normalizeCodexReport(report) {
  for (const requirement of report.requirements ?? []) {
    for (const evidence of requirement.evidence ?? []) {
      if (evidence.location === null) {
        delete evidence.location;
      }
    }
  }
  for (const entry of report.evidenceLog ?? []) {
    if (entry.artifact === null) {
      delete entry.artifact;
    }
  }
  return report;
}

async function generateWithCodex({ evidence, mission, schemaPath, outputPath, args }) {
  const prompt = buildPrompt({ evidence, mission, schemaPath });
  if (args["print-prompt"]) {
    process.stdout.write(prompt);
    return null;
  }

  const temporaryDirectory = await mkdtemp(path.join(tmpdir(), "repo-rescue-report-"));
  const candidatePath = path.join(temporaryDirectory, "candidate.json");
  const outputSchemaPath = path.join(temporaryDirectory, "codex-output.schema.json");
  const codexHome = path.join(temporaryDirectory, "codex-home");
  try {
    await mkdir(codexHome, { recursive: true });
    const sourceCodexHome = process.env.CODEX_HOME ?? path.join(homedir(), ".codex");
    try {
      await copyFile(path.join(sourceCodexHome, "auth.json"), path.join(codexHome, "auth.json"));
    } catch (error) {
      if (error.code !== "ENOENT") {
        throw error;
      }
    }
    const canonicalSchema = await readJson(schemaPath);
    await writeJsonAtomic(outputSchemaPath, makeCodexOutputSchema(canonicalSchema));
    const timeoutMs = Number.parseInt(args.timeout ?? "600", 10) * 1_000;
    const codexArgs = [
      "exec",
      "--model",
      "gpt-5.6",
      "--sandbox",
      "read-only",
      "--ephemeral",
      "--ignore-user-config",
      "--disable",
      "apps",
      "--disable",
      "plugins",
      "--disable",
      "remote_plugin",
      "--disable",
      "hooks",
      "--disable",
      "multi_agent",
      "--config",
      "model_context_window=128000",
      "--config",
      "model_auto_compact_token_limit=100000",
      "--color",
      "never",
      "--output-schema",
      outputSchemaPath,
      "--output-last-message",
      candidatePath,
      "--cd",
      evidence.repository.root,
      "-",
    ];
    const result = await runProcess(args["codex-bin"] ?? "codex", codexArgs, {
      cwd: SCRIPT_DIRECTORY,
      input: prompt,
      timeoutMs,
      maxBytes: 4_000_000,
      env: {
        CODEX_HOME: codexHome,
      },
    });
    if (result.exitCode !== 0 || result.timedOut || result.error) {
      throw new Error(
        `codex exec failed (${result.error ?? result.signal ?? result.exitCode}): ${result.stderr.trim()}`,
      );
    }
    const report = normalizeCodexReport(JSON.parse(await readFile(candidatePath, "utf8")));
    const validation = await validateReportDocument(report, schemaPath, evidence);
    if (!validation.valid) {
      const failures = [
        ...validation.schemaErrors.map((error) => `Schema: ${error}`),
        ...validation.semanticErrors.map((error) => `Semantic: ${error}`),
      ];
      throw new Error(`Codex produced an invalid report:\n${failures.join("\n")}`);
    }
    await writeJsonAtomic(outputPath, report);
    return report;
  } finally {
    await rm(temporaryDirectory, { recursive: true, force: true });
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2), {
    booleans: ["help", "print-prompt"],
    aliases: { h: "help" },
    repeatable: ["requirement"],
  });
  if (args.help) {
    process.stdout.write(HELP);
    return;
  }
  requireArgs(args, ["evidence", "output"]);
  if (args.fixture && !["incomplete", "corrected"].includes(args.fixture)) {
    throw new Error("--fixture must be incomplete or corrected");
  }

  const evidencePath = path.resolve(args.evidence);
  const outputPath = path.resolve(args.output);
  const schemaPath = path.resolve(args.schema ?? DEFAULT_SCHEMA_PATH);
  const collectedEvidence = await readJson(evidencePath);
  if (collectedEvidence.kind !== "repo-rescue-evidence") {
    throw new Error(`${evidencePath} is not Repo Rescue collector evidence`);
  }
  const missionOverride = args.mission ? await readJson(path.resolve(args.mission)) : null;
  const mission = missionFromEvidence(collectedEvidence, missionOverride, args);
  if (collectedEvidence.intent) {
    const collectedRequirements = JSON.stringify(collectedEvidence.intent.requirements);
    const requestedRequirements = JSON.stringify(mission.requirements);
    if (
      collectedEvidence.intent.objective !== mission.objective
      || collectedRequirements !== requestedRequirements
    ) {
      throw new Error("Intent overrides cannot contradict the objective/requirements in collector evidence");
    }
  }
  const evidence = {
    ...collectedEvidence,
    intent: collectedEvidence.intent ?? {
      id: mission.id,
      title: mission.title,
      objective: mission.objective,
      requirements: mission.requirements,
    },
  };

  let report;
  if (args.fixture) {
    report = fixtureReport({
      evidence,
      mission,
      scenario: args.fixture,
      generatedAt: isoTimestamp(args["generated-at"] ?? evidence.collectedAt),
      evidencePath: path.relative(process.cwd(), evidencePath) || path.basename(evidencePath),
    });
    const validation = await validateReportDocument(report, schemaPath, evidence);
    if (!validation.valid) {
      const failures = [
        ...validation.schemaErrors.map((error) => `Schema: ${error}`),
        ...validation.semanticErrors.map((error) => `Semantic: ${error}`),
      ];
      throw new Error(`Fixture construction failed validation:\n${failures.join("\n")}`);
    }
    await writeJsonAtomic(outputPath, report);
  } else {
    report = await generateWithCodex({
      evidence,
      mission,
      schemaPath,
      outputPath,
      args,
    });
    if (report === null) {
      return;
    }
  }

  process.stdout.write(
    `${report.reportSource === "codex" ? "GPT-5.6" : "Fixture"} report written to ${outputPath}\n`
    + `Mission ${report.summary.status}: ${report.summary.score}/100; `
    + `${report.summary.verifiedRequirements}/${report.summary.totalRequirements} requirements verified.\n`,
  );
}

const isEntrypoint = process.argv[1]
  && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isEntrypoint) {
  main().catch((error) => {
    printCliError(error);
    if (process.env.DEBUG_REPO_RESCUE) {
      process.stderr.write(`${error.stack ?? errorMessage(error)}\n`);
    }
  });
}
