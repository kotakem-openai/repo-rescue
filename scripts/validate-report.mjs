#!/usr/bin/env node

import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import Ajv2020 from "ajv/dist/2020.js";
import addFormats from "ajv-formats";
import {
  parseArgs,
  printCliError,
  readJson,
  requireArgs,
} from "./lib.mjs";

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_SCHEMA_PATH = path.resolve(
  SCRIPT_DIRECTORY,
  "../schemas/rescue-report.schema.json",
);

const HELP = `Repo Rescue report validator

Usage:
  node scripts/validate-report.mjs --report <report.json> [options]
  node scripts/validate-report.mjs <report.json> [options]

Options:
  --schema <schema.json>  JSON Schema (default: schemas/rescue-report.schema.json)
  --evidence <file.json>  Bind report claims to collector evidence
  --quiet                 Print only errors
  -h, --help              Show this help

Validation has two fail-closed layers:
  1. Ajv validates the complete JSON document against Draft 2020-12 Schema.
  2. Semantic checks verify cross-references, derived counts/status, checkpoint
     completeness, Bug coverage, and the 100-point Mission Cleared invariant.
`;

function duplicateValues(values) {
  const seen = new Set();
  const duplicates = new Set();
  for (const value of values) {
    if (seen.has(value)) {
      duplicates.add(value);
    }
    seen.add(value);
  }
  return [...duplicates].sort();
}

function addDuplicateErrors(errors, label, values) {
  for (const duplicate of duplicateValues(values)) {
    errors.push(`${label} contains duplicate id "${duplicate}".`);
  }
}

function deriveMissionStatus(report) {
  const requiredLogs = new Set(["diff", "dependency", "test", "lint", "rollback"]);
  const logsForKind = (kind) => report.evidenceLog.filter((entry) => entry.kind === kind);
  const hasFailedRequirement = report.requirements.some((requirement) => requirement.status === "failed");
  const hasFailedCheckpoint = report.checkpoints.some((checkpoint) => checkpoint.status === "failed");
  const hasFailedRequiredLog = [...requiredLogs].some(
    (kind) => logsForKind(kind).some((entry) => entry.status === "failed"),
  );
  const allRequirementsPassed = report.requirements.every((requirement) => requirement.status === "passed");
  const allCheckpointsPassed = report.checkpoints.every((checkpoint) => checkpoint.status === "passed");
  const allRequiredLogsPassed = [...requiredLogs].every((kind) => {
    const entries = logsForKind(kind);
    return entries.length > 0 && entries.every((entry) => entry.status === "passed");
  });

  if (
    allRequirementsPassed
    && allCheckpointsPassed
    && allRequiredLogsPassed
    && report.rollback.status === "passed"
    && report.rollback.verified
  ) {
    return "passed";
  }
  if (hasFailedRequirement || hasFailedCheckpoint || hasFailedRequiredLog || report.rollback.status === "failed") {
    return "failed";
  }
  return "warning";
}

function collectorBindingErrors(report, evidence) {
  const errors = [];
  const intent = evidence.intent;
  if (!intent?.objective || !Array.isArray(intent.requirements)) {
    errors.push("Collector evidence has no objective/requirements to bind the report mission.");
  } else {
    if (report.mission.objective !== intent.objective) {
      errors.push("mission.objective does not exactly match collector intent.");
    }
    if (report.requirements.length !== intent.requirements.length) {
      errors.push("Report requirement count does not match collector intent.");
    }
    const compared = Math.min(report.requirements.length, intent.requirements.length);
    for (let index = 0; index < compared; index += 1) {
      const reportRequirement = report.requirements[index];
      const intentRequirement = intent.requirements[index];
      if (
        reportRequirement.id !== intentRequirement.id
        || reportRequirement.text !== intentRequirement.text
      ) {
        errors.push(
          `Requirement at index ${index} does not exactly match collector intent (${intentRequirement.id}).`,
        );
      }
    }
  }

  for (const [field, expected] of [
    ["repository", evidence.repository.name],
    ["baseRef", evidence.repository.baseRef],
    ["headRef", evidence.repository.headRef],
    ["generatedAt", evidence.collectedAt],
  ]) {
    if (report.mission[field] !== expected) {
      errors.push(
        `mission.${field} is "${report.mission[field]}"; collector evidence requires "${expected}".`,
      );
    }
  }

  const changedFiles = new Set(evidence.git.changedFiles.map((entry) => entry.path));
  const sourceMapsToDiff = (source) => (
    source === evidence.git.command
    || [...changedFiles].some((filePath) => source === filePath || source.includes(filePath))
  );
  for (const requirement of report.requirements) {
    for (const item of requirement.evidence) {
      if (item.type === "code") {
        const locationPath = item.location
          ?.replace(/^\.?\//, "")
          .split(/[:#]/, 1)[0];
        if (!locationPath || !changedFiles.has(locationPath)) {
          errors.push(
            `Code evidence "${item.id}" location does not map to a changed file.`,
          );
        }
        if (!sourceMapsToDiff(item.source)) {
          errors.push(
            `Code evidence "${item.id}" source does not map to the collected diff.`,
          );
        }
      }
      if (item.type === "test") {
        if (item.source !== evidence.commands.test.command) {
          errors.push(
            `Test evidence "${item.id}" source does not match the collected test command.`,
          );
        }
        if (requirement.status === "passed" && evidence.commands.test.status !== "passed") {
          errors.push(
            `Passed requirement "${requirement.id}" cites test evidence, but collected tests failed.`,
          );
        }
      }
    }
  }

  const expectedLogs = {
    diff: {
      command: evidence.git.command,
      status: evidence.git.status,
    },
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
    },
  };
  for (const [kind, expected] of Object.entries(expectedLogs)) {
    const entries = report.evidenceLog.filter((entry) => entry.kind === kind);
    for (const entry of entries) {
      if (entry.command !== expected.command) {
        errors.push(
          `Evidence log "${entry.id}" command does not match collected ${kind} evidence.`,
        );
      }
      if (entry.status !== expected.status) {
        errors.push(
          `Evidence log "${entry.id}" status is "${entry.status}"; collected ${kind} status is "${expected.status}".`,
        );
      }
    }
  }

  if (report.rollback.command !== evidence.rollback.command) {
    errors.push("rollback.command does not match collector evidence.");
  }
  if (
    report.rollback.status !== evidence.rollback.status
    || report.rollback.verified !== evidence.rollback.verified
  ) {
    errors.push("Rollback status/verification does not match collector evidence.");
  }
  return errors;
}

export function semanticErrors(report, evidence = null) {
  const errors = [];
  const requirementIds = report.requirements.map((requirement) => requirement.id);
  const checkpointIds = report.checkpoints.map((checkpoint) => checkpoint.id);
  const bugIds = report.bugs.map((bug) => bug.id);
  const riskIds = report.risks.map((risk) => risk.id);
  const logIds = report.evidenceLog.map((entry) => entry.id);
  const requirementEvidence = report.requirements.flatMap((requirement) => requirement.evidence);
  const evidenceIds = requirementEvidence.map((entry) => entry.id);
  const requirementIdSet = new Set(requirementIds);
  const evidenceIdSet = new Set([...evidenceIds, ...logIds]);

  addDuplicateErrors(errors, "requirements", requirementIds);
  addDuplicateErrors(errors, "checkpoints", checkpointIds);
  addDuplicateErrors(errors, "bugs", bugIds);
  addDuplicateErrors(errors, "risks", riskIds);
  addDuplicateErrors(errors, "evidenceLog", logIds);
  addDuplicateErrors(
    errors,
    "evidenceLog kinds",
    report.evidenceLog.map((entry) => entry.kind),
  );
  addDuplicateErrors(errors, "requirement evidence", evidenceIds);

  const expectedCheckpoints = ["intent", "tests", "risk", "rollback"];
  for (const id of expectedCheckpoints) {
    if (!checkpointIds.includes(id)) {
      errors.push(`Missing required checkpoint "${id}".`);
    }
  }
  for (const id of checkpointIds) {
    if (!expectedCheckpoints.includes(id)) {
      errors.push(`Unexpected checkpoint "${id}".`);
    }
  }

  for (const requirement of report.requirements) {
    if (
      requirement.status === "passed"
      && !requirement.evidence.some((entry) => entry.type === "code" || entry.type === "test")
    ) {
      errors.push(
        `Passed requirement "${requirement.id}" has no direct code or test evidence.`,
      );
    }
  }

  const nonPassedRequirementIds = new Set(
    report.requirements
      .filter((requirement) => requirement.status !== "passed")
      .map((requirement) => requirement.id),
  );
  const bugRequirementIds = new Set(report.bugs.map((bug) => bug.requirementId));
  for (const requirementId of nonPassedRequirementIds) {
    if (!bugRequirementIds.has(requirementId)) {
      errors.push(`Non-passed requirement "${requirementId}" has no Bug card.`);
    }
  }
  for (const bug of report.bugs) {
    if (!requirementIdSet.has(bug.requirementId)) {
      errors.push(`Bug "${bug.id}" references unknown requirement "${bug.requirementId}".`);
    } else if (!nonPassedRequirementIds.has(bug.requirementId)) {
      errors.push(`Bug "${bug.id}" references passed requirement "${bug.requirementId}".`);
    }
  }

  for (const checkpoint of report.checkpoints) {
    if (checkpoint.status === "passed" && checkpoint.evidenceIds.length === 0) {
      errors.push(`Passed checkpoint "${checkpoint.id}" has no cited evidence.`);
    }
    for (const evidenceId of checkpoint.evidenceIds) {
      if (!evidenceIdSet.has(evidenceId)) {
        errors.push(`Checkpoint "${checkpoint.id}" references unknown evidence "${evidenceId}".`);
      }
    }
  }

  const requiredLogKinds = ["diff", "dependency", "test", "lint", "rollback"];
  for (const kind of requiredLogKinds) {
    if (!report.evidenceLog.some((entry) => entry.kind === kind)) {
      errors.push(`Evidence log is missing required "${kind}" collection evidence.`);
    }
  }

  const testLogFailed = report.evidenceLog.some(
    (entry) => entry.kind === "test" && entry.status === "failed",
  );
  const testsCheckpoint = report.checkpoints.find((checkpoint) => checkpoint.id === "tests");
  if (testLogFailed && testsCheckpoint?.status === "passed") {
    errors.push("Tests checkpoint cannot pass while collected test output failed.");
  }
  const rollbackCheckpoint = report.checkpoints.find((checkpoint) => checkpoint.id === "rollback");
  if (
    rollbackCheckpoint?.status === "passed"
    && (report.rollback.status !== "passed" || !report.rollback.verified)
  ) {
    errors.push("Rollback checkpoint cannot pass without a verified passed rollback.");
  }

  const verifiedRequirements = report.requirements.filter(
    (requirement) => requirement.status === "passed",
  ).length;
  if (report.summary.verifiedRequirements !== verifiedRequirements) {
    errors.push(
      `summary.verifiedRequirements is ${report.summary.verifiedRequirements}; expected ${verifiedRequirements}.`,
    );
  }
  if (report.summary.totalRequirements !== report.requirements.length) {
    errors.push(
      `summary.totalRequirements is ${report.summary.totalRequirements}; expected ${report.requirements.length}.`,
    );
  }

  const derivedStatus = deriveMissionStatus(report);
  if (report.summary.status !== derivedStatus) {
    errors.push(`summary.status is "${report.summary.status}"; evidence derives "${derivedStatus}".`);
  }

  const missionCleared = derivedStatus === "passed";
  if (missionCleared && report.summary.score !== 100) {
    errors.push("A fully passed mission must have a score of 100.");
  }
  if (!missionCleared && report.summary.score === 100) {
    errors.push("A mission with non-passed evidence cannot have a score of 100.");
  }
  if (missionCleared && report.bugs.length > 0) {
    errors.push("A cleared mission cannot contain Bug cards.");
  }
  const expectedModel = {
    codex: "gpt-5.6",
    fixture: "fixture",
    collector: "collector",
  }[report.reportSource];
  if (report.mission.model !== expectedModel) {
    errors.push(
      `mission.model must be "${expectedModel}" for reportSource "${report.reportSource}"; received "${report.mission.model}".`,
    );
  }
  if (evidence) {
    errors.push(...collectorBindingErrors(report, evidence));
  }

  return errors;
}

function formatAjvError(error) {
  const pathLabel = error.instancePath || "/";
  return `${pathLabel} ${error.message ?? "is invalid"}`;
}

export async function validateReportDocument(
  report,
  schemaPath = DEFAULT_SCHEMA_PATH,
  evidence = null,
) {
  const schema = await readJson(schemaPath);
  const ajv = new Ajv2020({
    allErrors: true,
    strict: true,
  });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  const schemaValid = validate(report);
  const schemaErrors = schemaValid ? [] : (validate.errors ?? []).map(formatAjvError);
  const semantic = schemaValid ? semanticErrors(report, evidence) : [];
  return {
    valid: schemaErrors.length === 0 && semantic.length === 0,
    schemaErrors,
    semanticErrors: semantic,
  };
}

async function main() {
  const args = parseArgs(process.argv.slice(2), {
    booleans: ["help", "quiet"],
    aliases: { h: "help" },
  });
  if (args.help) {
    process.stdout.write(HELP);
    return;
  }
  args.report ??= args._[0];
  requireArgs(args, ["report"]);
  const reportPath = path.resolve(args.report);
  const schemaPath = path.resolve(args.schema ?? DEFAULT_SCHEMA_PATH);
  const report = await readJson(reportPath);
  const evidence = args.evidence ? await readJson(path.resolve(args.evidence)) : null;
  const result = await validateReportDocument(report, schemaPath, evidence);
  if (!result.valid) {
    for (const error of result.schemaErrors) {
      process.stderr.write(`Schema: ${error}\n`);
    }
    for (const error of result.semanticErrors) {
      process.stderr.write(`Semantic: ${error}\n`);
    }
    process.exitCode = 1;
    return;
  }
  if (!args.quiet) {
    process.stdout.write(
      `Valid Repo Rescue report: ${reportPath}\n`
      + `${report.summary.verifiedRequirements}/${report.summary.totalRequirements} requirements verified; score ${report.summary.score}.\n`,
    );
  }
}

const isEntrypoint = process.argv[1]
  && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isEntrypoint) {
  main().catch(printCliError);
}
