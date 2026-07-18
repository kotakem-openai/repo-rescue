import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

import {
  makeCodexOutputSchema,
  normalizeCodexReport,
} from "../generate-report.mjs";
import { validateReportDocument } from "../validate-report.mjs";

const execFileAsync = promisify(execFile);
const TEST_DIRECTORY = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(TEST_DIRECTORY, "../..");
const RUN_DEMO = path.join(PROJECT_ROOT, "scripts/run-demo.mjs");
const GENERATE_REPORT = path.join(PROJECT_ROOT, "scripts/generate-report.mjs");
const SCHEMA = path.join(PROJECT_ROOT, "schemas/rescue-report.schema.json");

test("offline demo fails first, passes second, and emits valid reports", async (context) => {
  const temporary = await mkdtemp(path.join(tmpdir(), "repo-rescue-test-"));
  context.after(async () => {
    await rm(temporary, { recursive: true, force: true });
  });
  const outputDirectory = path.join(temporary, "outputs");
  const workDirectory = path.join(temporary, "work");
  const { stdout } = await execFileAsync(
    process.execPath,
    [
      RUN_DEMO,
      "--scenario",
      "both",
      "--output-dir",
      outputDirectory,
      "--work-dir",
      workDirectory,
      "--schema",
      SCHEMA,
    ],
    {
      cwd: PROJECT_ROOT,
      timeout: 60_000,
      maxBuffer: 4_000_000,
    },
  );

  assert.match(stdout, /MISSION BLOCKED/);
  assert.match(stdout, /MISSION CLEARED/);
  const failed = JSON.parse(await readFile(path.join(outputDirectory, "failed-report.json"), "utf8"));
  const passed = JSON.parse(await readFile(path.join(outputDirectory, "passed-report.json"), "utf8"));
  const failedEvidenceFirst = await readFile(path.join(outputDirectory, "failed-evidence.json"), "utf8");
  const passedEvidenceFirst = await readFile(path.join(outputDirectory, "passed-evidence.json"), "utf8");
  const failedEvidence = JSON.parse(failedEvidenceFirst);
  const passedEvidence = JSON.parse(passedEvidenceFirst);
  assert.equal(failed.reportSource, "fixture");
  assert.equal(failed.summary.status, "failed");
  assert.ok(failed.summary.score < 100);
  assert.ok(failed.bugs.length > 0);
  assert.equal(passed.reportSource, "fixture");
  assert.equal(passed.summary.status, "passed");
  assert.equal(passed.summary.score, 100);
  assert.equal(passed.bugs.length, 0);
  assert.equal((await validateReportDocument(failed, SCHEMA)).valid, true);
  assert.equal((await validateReportDocument(passed, SCHEMA)).valid, true);
  assert.equal((await validateReportDocument(failed, SCHEMA, failedEvidence)).valid, true);
  assert.equal((await validateReportDocument(passed, SCHEMA, passedEvidence)).valid, true);
  const fabricated = await validateReportDocument(passed, SCHEMA, failedEvidence);
  assert.equal(fabricated.valid, false);
  assert.ok(
    fabricated.semanticErrors.some((error) => error.includes("mission.headRef")),
  );
  await assert.rejects(
    execFileAsync(
      process.execPath,
      [
        GENERATE_REPORT,
        "--evidence",
        path.join(outputDirectory, "failed-evidence.json"),
        "--output",
        path.join(outputDirectory, "must-not-pass.json"),
        "--schema",
        SCHEMA,
        "--fixture",
        "corrected",
      ],
      { cwd: PROJECT_ROOT, timeout: 30_000 },
    ),
    (error) => {
      assert.match(error.stderr, /Fixture scenario mismatch/);
      return true;
    },
  );

  await execFileAsync(
    process.execPath,
    [
      RUN_DEMO,
      "--scenario",
      "both",
      "--output-dir",
      outputDirectory,
      "--work-dir",
      workDirectory,
      "--schema",
      SCHEMA,
    ],
    {
      cwd: PROJECT_ROOT,
      timeout: 60_000,
      maxBuffer: 4_000_000,
    },
  );
  assert.equal(
    await readFile(path.join(outputDirectory, "failed-evidence.json"), "utf8"),
    failedEvidenceFirst,
  );
  assert.equal(
    await readFile(path.join(outputDirectory, "passed-evidence.json"), "utf8"),
    passedEvidenceFirst,
  );
});

test("schema rejects passed requirements without direct code or test evidence", async () => {
  const fixturePath = path.join(PROJECT_ROOT, "app/src/fixtures/passed-report.json");
  const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
  fixture.requirements[0].evidence = [
    {
      id: "EV-ROLLBACK-ONLY",
      type: "rollback",
      source: "git apply --reverse --check",
      detail: "This proves rollback, not the requested behavior.",
    },
  ];
  const validation = await validateReportDocument(fixture, SCHEMA);
  assert.equal(validation.valid, false);
  assert.ok(validation.schemaErrors.some((error) => error.includes("contain")));
});

test("validator rejects duplicate evidence-log kinds and any hidden failure", async () => {
  const fixturePath = path.join(PROJECT_ROOT, "app/src/fixtures/passed-report.json");
  const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
  fixture.evidenceLog.push({
    ...fixture.evidenceLog.find((entry) => entry.kind === "test"),
    id: "LOG-TEST-HIDDEN-FAILURE",
    status: "failed",
    summary: "A second test collector failed.",
  });
  const validation = await validateReportDocument(fixture, SCHEMA);
  assert.equal(validation.valid, false);
  assert.ok(
    validation.semanticErrors.some((error) => error.includes("evidenceLog kinds")),
  );
  assert.ok(
    validation.semanticErrors.some((error) => error.includes('derives "failed"')),
  );
});

test("Codex response schema requires every property and normalizes nullable optionals", async () => {
  const canonical = JSON.parse(await readFile(SCHEMA, "utf8"));
  const outputSchema = makeCodexOutputSchema(canonical);

  function assertStrictObjects(node) {
    if (Array.isArray(node)) {
      node.forEach(assertStrictObjects);
      return;
    }
    if (!node || typeof node !== "object") {
      return;
    }
    if (node.properties) {
      assert.deepEqual(
        [...node.required].sort(),
        Object.keys(node.properties).sort(),
      );
      assert.equal(node.additionalProperties, false);
    }
    assert.equal("allOf" in node, false);
    assert.equal("contains" in node, false);
    Object.values(node).forEach(assertStrictObjects);
  }
  assertStrictObjects(outputSchema);

  const fixturePath = path.join(PROJECT_ROOT, "app/src/fixtures/passed-report.json");
  const fixture = JSON.parse(await readFile(fixturePath, "utf8"));
  fixture.requirements[0].evidence[0].location = null;
  fixture.evidenceLog[0].artifact = null;
  normalizeCodexReport(fixture);
  assert.equal("location" in fixture.requirements[0].evidence[0], false);
  assert.equal("artifact" in fixture.evidenceLog[0], false);
  assert.equal((await validateReportDocument(fixture, SCHEMA)).valid, true);
});
