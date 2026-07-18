#!/usr/bin/env node

import { cp, mkdir, readFile, rm } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import {
  errorMessage,
  parseArgs,
  printCliError,
  readJson,
  runGit,
  runProcess,
} from "./lib.mjs";

const SCRIPT_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(SCRIPT_DIRECTORY, "..");
const DEMO_SOURCE = path.join(PROJECT_ROOT, "demo-repo");
const COLLECT_SCRIPT = path.join(SCRIPT_DIRECTORY, "collect-evidence.mjs");
const GENERATE_SCRIPT = path.join(SCRIPT_DIRECTORY, "generate-report.mjs");
const VALIDATE_SCRIPT = path.join(SCRIPT_DIRECTORY, "validate-report.mjs");
const DEFAULT_SCHEMA = path.join(PROJECT_ROOT, "schemas/rescue-report.schema.json");

const HELP = `Repo Rescue two-scan demo

Usage:
  node scripts/run-demo.mjs [options]

Options:
  --scenario <both|incomplete|corrected>  Default: both
  --reporter <fixture|codex>              Default: fixture
  --output-dir <path>                     Default: outputs
  --work-dir <path>                       Default: work
  --schema <path>                         Default: schemas/rescue-report.schema.json
  --codex-bin <path>                      Forwarded to generate-report
  -h, --help                              Show this help

Examples:
  # Reliable offline hackathon flow: first scan fails, second scan passes.
  node scripts/run-demo.mjs

  # Run just one deterministic fixture scan.
  node scripts/run-demo.mjs --scenario incomplete
  node scripts/run-demo.mjs --scenario corrected

  # Replace fixture judgment with the real read-only GPT-5.6 path.
  node scripts/run-demo.mjs --reporter codex

Each scan creates a disposable nested git repository under work/, commits the
baseline and selected variant, collects fresh evidence, generates a report,
and validates it before declaring the scenario result.
`;

const SCENARIOS = {
  incomplete: {
    branch: "feature/dark-mode-incomplete",
    expectedStatus: "failed",
    expectedScore: null,
    timestamp: "2026-07-18T05:20:00.000Z",
    commitDate: "2026-07-18T00:01:00.000Z",
    reportFile: "failed-report.json",
    evidenceFile: "failed-evidence.json",
  },
  corrected: {
    branch: "feature/dark-mode-corrected",
    expectedStatus: "passed",
    expectedScore: 100,
    timestamp: "2026-07-18T05:24:00.000Z",
    commitDate: "2026-07-18T00:02:00.000Z",
    reportFile: "passed-report.json",
    evidenceFile: "passed-evidence.json",
  },
};

function gitEnvironment(date) {
  return {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
    GIT_CONFIG_NOSYSTEM: "1",
  };
}

async function requireSuccess(result, label) {
  if (result.exitCode !== 0 || result.timedOut || result.error) {
    throw new Error(
      `${label} failed (${result.error ?? result.signal ?? result.exitCode}):\n${result.stderr}`,
    );
  }
  return result;
}

async function git(repo, commandArgs, date = "2026-07-18T00:00:00.000Z") {
  return await requireSuccess(
    await runGit(commandArgs, {
      cwd: repo,
      env: gitEnvironment(date),
      timeoutMs: 30_000,
    }),
    `git ${commandArgs.join(" ")}`,
  );
}

async function prepareScenario(scenario, workDirectory) {
  const config = SCENARIOS[scenario];
  const scenarioRoot = path.join(workDirectory, scenario);
  const repo = path.join(scenarioRoot, "demo-repo");
  await rm(scenarioRoot, { recursive: true, force: true });
  await mkdir(scenarioRoot, { recursive: true });
  await cp(DEMO_SOURCE, repo, { recursive: true });

  await git(repo, ["init", "-b", "main"]);
  await git(repo, ["config", "user.name", "Repo Rescue"]);
  await git(repo, ["config", "user.email", "repo-rescue@example.invalid"]);
  await git(repo, ["config", "commit.gpgsign", "false"]);
  await git(repo, ["config", "core.autocrlf", "false"]);
  await git(repo, ["add", "."]);
  await git(
    repo,
    ["commit", "--quiet", "-m", "Baseline settings page"],
    "2026-07-18T00:00:00.000Z",
  );
  await git(repo, ["switch", "--quiet", "-c", config.branch], config.commitDate);

  await requireSuccess(
    await runProcess(
      process.execPath,
      [path.join(repo, "scripts/apply-variant.mjs"), scenario],
      { cwd: repo, timeoutMs: 30_000 },
    ),
    `apply ${scenario} variant`,
  );
  await git(repo, ["add", "src/theme.js", "tests/theme.test.mjs"], config.commitDate);
  await git(
    repo,
    ["commit", "--quiet", "-m", `Implement ${scenario} dark mode`],
    config.commitDate,
  );
  return repo;
}

async function runNodeScript(script, commandArgs, label) {
  const result = await runProcess(process.execPath, [script, ...commandArgs], {
    cwd: PROJECT_ROOT,
    timeoutMs: 720_000,
    maxBytes: 4_000_000,
  });
  await requireSuccess(result, label);
  if (result.stdout.trim()) {
    process.stdout.write(`${result.stdout.trim()}\n`);
  }
}

async function runScenario(scenario, options) {
  const config = SCENARIOS[scenario];
  process.stdout.write(`\n${scenario === "incomplete" ? "SCAN 1" : "SCAN 2"} · ${scenario.toUpperCase()}\n`);
  process.stdout.write(`${"─".repeat(44)}\n`);
  const repo = await prepareScenario(scenario, options.workDirectory);
  const missionPath = path.join(repo, "mission.json");
  const mission = JSON.parse(await readFile(missionPath, "utf8"));
  const evidencePath = path.join(options.outputDirectory, config.evidenceFile);
  const reportPath = path.join(options.outputDirectory, config.reportFile);

  await runNodeScript(
    COLLECT_SCRIPT,
    [
      "--repo",
      repo,
      "--base",
      "main",
      "--test",
      mission.verification.testCommand,
      "--lint",
      mission.verification.lintCommand,
      "--mission",
      missionPath,
      "--generated-at",
      config.timestamp,
      "--output",
      evidencePath,
    ],
    `${scenario} evidence collection`,
  );

  const reportArguments = [
    "--evidence",
    evidencePath,
    "--output",
    reportPath,
    "--schema",
    options.schema,
    "--generated-at",
    config.timestamp,
  ];
  if (options.reporter === "fixture") {
    reportArguments.push("--fixture", scenario);
  } else if (options.codexBin) {
    reportArguments.push("--codex-bin", options.codexBin);
  }
  await runNodeScript(
    GENERATE_SCRIPT,
    reportArguments,
    `${scenario} report generation`,
  );
  await runNodeScript(
    VALIDATE_SCRIPT,
    [
      "--report",
      reportPath,
      "--schema",
      options.schema,
      "--evidence",
      evidencePath,
    ],
    `${scenario} report validation`,
  );

  const report = await readJson(reportPath);
  if (report.summary.status !== config.expectedStatus) {
    throw new Error(
      `${scenario} demo expected ${config.expectedStatus}, received ${report.summary.status}`,
    );
  }
  if (config.expectedScore !== null && report.summary.score !== config.expectedScore) {
    throw new Error(
      `${scenario} demo expected score ${config.expectedScore}, received ${report.summary.score}`,
    );
  }
  if (scenario === "incomplete" && report.summary.score === 100) {
    throw new Error("Incomplete demo was incorrectly marked Mission Cleared");
  }

  process.stdout.write(
    `${scenario === "corrected" ? "✓ MISSION CLEARED" : "✕ MISSION BLOCKED"}`
    + ` · ${report.summary.score}/100`
    + ` · ${report.summary.verifiedRequirements}/${report.summary.totalRequirements} verified\n`,
  );
  process.stdout.write(`Report: ${reportPath}\n`);
  return report;
}

async function main() {
  const args = parseArgs(process.argv.slice(2), {
    booleans: ["help"],
    aliases: { h: "help" },
  });
  if (args.help) {
    process.stdout.write(HELP);
    return;
  }
  const scenario = args.scenario ?? "both";
  const reporter = args.reporter ?? "fixture";
  if (!["both", "incomplete", "corrected"].includes(scenario)) {
    throw new Error("--scenario must be both, incomplete, or corrected");
  }
  if (!["fixture", "codex"].includes(reporter)) {
    throw new Error("--reporter must be fixture or codex");
  }

  const options = {
    reporter,
    codexBin: args["codex-bin"],
    outputDirectory: path.resolve(args["output-dir"] ?? path.join(PROJECT_ROOT, "outputs")),
    workDirectory: path.resolve(args["work-dir"] ?? path.join(PROJECT_ROOT, "work")),
    schema: path.resolve(args.schema ?? DEFAULT_SCHEMA),
  };
  await mkdir(options.outputDirectory, { recursive: true });
  await mkdir(options.workDirectory, { recursive: true });

  const selected = scenario === "both" ? ["incomplete", "corrected"] : [scenario];
  for (const selectedScenario of selected) {
    await runScenario(selectedScenario, options);
  }

  if (selected.length === 2) {
    process.stdout.write(
      "\nDemo contract proven: the same mission fails before persistence and clears after the fix.\n",
    );
  }
}

main().catch((error) => {
  printCliError(error);
  if (process.env.DEBUG_REPO_RESCUE) {
    process.stderr.write(`${error.stack ?? errorMessage(error)}\n`);
  }
});
