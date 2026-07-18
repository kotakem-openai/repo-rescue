#!/usr/bin/env node

import { createHash } from "node:crypto";
import { access, readFile } from "node:fs/promises";
import path from "node:path";
import {
  compactResult,
  errorMessage,
  isoTimestamp,
  parseArgs,
  printCliError,
  quoteShell,
  readJson,
  requireArgs,
  resultStatus,
  runGit,
  runShell,
  writeJsonAtomic,
} from "./lib.mjs";

const HELP = `Repo Rescue deterministic evidence collector

Usage:
  node scripts/collect-evidence.mjs --repo <path> --base <git-ref> \\
    --test <command> --lint <command> --output <evidence.json> [options]

Required:
  --repo <path>               Repository to inspect (never modified)
  --base <git-ref>            Base commit/ref for the patch
  --output <path>             Evidence JSON destination

Checks:
  --test <command>            Deterministic test command; omission is recorded as failed
  --lint <command>            Deterministic lint command; omission is recorded as failed
  --rollback-command <text>   Declared rollback command (not executed)
  --mission <mission.json>    Optional objective and requirements to preserve with evidence

Determinism:
  --generated-at <ISO time>   Override collection timestamp (or set SOURCE_DATE_EPOCH)
  --timeout <seconds>         Per-command timeout (default: 120)
  --max-output-bytes <bytes>  Per-stream output cap (default: 2000000)

Other:
  -h, --help                  Show this help

The collector reads git state, runs only the explicitly supplied test/lint
commands, checks the patch with "git apply --reverse --check", and writes one
audit JSON file. A failing test/lint is evidence and does not make collection
itself fail.
`;

const DEPENDENCY_MANIFEST = /(^|\/)(package\.json|package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|requirements[^/]*\.txt|pyproject\.toml|poetry\.lock|Pipfile(?:\.lock)?|Cargo\.toml|Cargo\.lock|go\.mod|go\.sum|Gemfile(?:\.lock)?|composer\.json|composer\.lock)$/;
const LOCKFILE = /(^|\/)(package-lock\.json|npm-shrinkwrap\.json|pnpm-lock\.yaml|yarn\.lock|poetry\.lock|Pipfile\.lock|Cargo\.lock|go\.sum|Gemfile\.lock|composer\.lock)$/;
const PACKAGE_SECTIONS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
  "bundledDependencies",
];

function parseNameStatus(raw) {
  const tokens = raw.split("\0");
  if (tokens.at(-1) === "") {
    tokens.pop();
  }
  const files = [];
  for (let index = 0; index < tokens.length;) {
    const statusToken = tokens[index++];
    const code = statusToken[0];
    if (code === "R" || code === "C") {
      const previousPath = tokens[index++];
      const filePath = tokens[index++];
      files.push({
        path: filePath,
        previousPath,
        status: code === "R" ? "renamed" : "copied",
        similarity: Number.parseInt(statusToken.slice(1), 10) || null,
      });
    } else {
      const filePath = tokens[index++];
      const status = {
        A: "added",
        D: "deleted",
        M: "modified",
        T: "type-changed",
        U: "unmerged",
      }[code] ?? "unknown";
      files.push({ path: filePath, status });
    }
  }
  return files.sort((left, right) => left.path.localeCompare(right.path));
}

function parseNulList(raw) {
  return raw.split("\0").filter(Boolean).sort((left, right) => left.localeCompare(right));
}

function parsePackageJson(source, label, errors) {
  if (source === null) {
    return {};
  }
  try {
    return JSON.parse(source);
  } catch (error) {
    errors.push(`${label}: ${error.message}`);
    return {};
  }
}

function dependencyMap(packageJson) {
  const entries = new Map();
  for (const section of PACKAGE_SECTIONS) {
    const value = packageJson?.[section];
    if (Array.isArray(value)) {
      for (const dependency of value) {
        entries.set(`${section}:${dependency}`, {
          name: dependency,
          scope: section,
          version: "(bundled)",
        });
      }
    } else if (value && typeof value === "object") {
      for (const [name, version] of Object.entries(value)) {
        entries.set(`${section}:${name}`, {
          name,
          scope: section,
          version: String(version),
        });
      }
    }
  }
  return entries;
}

function comparePackageDependencies(manifest, beforeJson, afterJson) {
  const before = dependencyMap(beforeJson);
  const after = dependencyMap(afterJson);
  const keys = [...new Set([...before.keys(), ...after.keys()])].sort();
  return keys.flatMap((key) => {
    const previous = before.get(key);
    const current = after.get(key);
    if (!previous) {
      return [{
        manifest,
        name: current.name,
        scope: current.scope,
        change: "added",
        before: null,
        after: current.version,
      }];
    }
    if (!current) {
      return [{
        manifest,
        name: previous.name,
        scope: previous.scope,
        change: "removed",
        before: previous.version,
        after: null,
      }];
    }
    if (previous.version !== current.version) {
      return [{
        manifest,
        name: current.name,
        scope: current.scope,
        change: "updated",
        before: previous.version,
        after: current.version,
      }];
    }
    return [];
  });
}

async function readAtBase(repoRoot, baseRef, relativePath) {
  const result = await runGit(["show", `${baseRef}:${relativePath}`], {
    cwd: repoRoot,
    normalize: false,
  });
  return result.exitCode === 0 ? result.stdout : null;
}

async function readAtWorktree(repoRoot, relativePath) {
  try {
    return await readFile(path.join(repoRoot, relativePath), "utf8");
  } catch {
    return null;
  }
}

async function collectDependencies(repoRoot, baseRef, changedFiles) {
  const manifestFiles = changedFiles
    .map((entry) => entry.path)
    .filter((filePath) => DEPENDENCY_MANIFEST.test(filePath))
    .sort();
  const lockfiles = manifestFiles.filter((filePath) => LOCKFILE.test(filePath));
  const changes = [];
  const parseErrors = [];

  for (const manifest of manifestFiles.filter((filePath) => filePath.endsWith("package.json"))) {
    const beforeSource = await readAtBase(repoRoot, baseRef, manifest);
    const afterSource = await readAtWorktree(repoRoot, manifest);
    const beforeJson = parsePackageJson(beforeSource, `${manifest} at ${baseRef}`, parseErrors);
    const afterJson = parsePackageJson(afterSource, `${manifest} in worktree`, parseErrors);
    changes.push(...comparePackageDependencies(manifest, beforeJson, afterJson));
  }

  return {
    command: `git diff --name-status --find-renames ${baseRef} --`,
    status: parseErrors.length > 0 ? "failed" : "passed",
    manifestFiles,
    lockfiles,
    changes,
    parseErrors,
    summary: changes.length === 0
      ? `No dependency version changes detected${manifestFiles.length === 0 ? "." : ` in ${manifestFiles.length} changed manifest file(s).`}`
      : `${changes.length} dependency change(s) detected across ${new Set(changes.map((change) => change.manifest)).size} manifest(s).`,
  };
}

function missingCommand(commandKind) {
  return {
    command: "",
    configured: false,
    exitCode: null,
    signal: null,
    timedOut: false,
    truncated: false,
    stdout: "",
    stderr: `No ${commandKind} command was configured.\n`,
    error: "not-configured",
    status: "failed",
  };
}

async function collectCommand(command, commandKind, options) {
  if (!command) {
    return missingCommand(commandKind);
  }
  const result = await runShell(command, {
    ...options,
    env: {
      ...options.env,
      NODE_TEST_CONTEXT: null,
    },
  });
  return {
    ...compactResult(result),
    command,
    configured: true,
  };
}

async function collectUntrackedPatch(repoRoot, untrackedFiles, maxBytes) {
  const chunks = [];
  const errors = [];
  for (const filePath of untrackedFiles) {
    const result = await runGit(
      ["diff", "--binary", "--no-ext-diff", "--no-index", "--", "/dev/null", filePath],
      { cwd: repoRoot, normalize: false, maxBytes },
    );
    if (result.exitCode !== 0 && result.exitCode !== 1) {
      errors.push(`${filePath}: ${result.stderr.trim() || result.error || `git exited ${result.exitCode}`}`);
      continue;
    }
    chunks.push(result.stdout);
  }
  return { patch: chunks.join(""), errors };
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
  requireArgs(args, ["repo", "base", "output"]);

  const timeoutMs = Number.parseInt(args.timeout ?? "120", 10) * 1_000;
  const maxBytes = Number.parseInt(args["max-output-bytes"] ?? "2000000", 10);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error("--timeout must be a positive number of seconds");
  }
  if (!Number.isFinite(maxBytes) || maxBytes < 1_000) {
    throw new Error("--max-output-bytes must be at least 1000");
  }

  const requestedRepo = path.resolve(args.repo);
  await access(requestedRepo);
  const rootResult = await runGit(["rev-parse", "--show-toplevel"], {
    cwd: requestedRepo,
    normalize: false,
  });
  if (rootResult.exitCode !== 0) {
    throw new Error(`${requestedRepo} is not a git repository: ${rootResult.stderr.trim()}`);
  }
  const repoRoot = path.resolve(rootResult.stdout.trim());
  const baseRef = args.base;

  const baseResult = await runGit(["rev-parse", "--verify", `${baseRef}^{commit}`], {
    cwd: repoRoot,
    normalize: false,
  });
  if (baseResult.exitCode !== 0) {
    throw new Error(`Base ref ${baseRef} does not resolve to a commit`);
  }
  const baseSha = baseResult.stdout.trim();

  const [headShaResult, headRefResult, nameStatusResult, untrackedResult, trackedPatchResult, diffCheckResult] = await Promise.all([
    runGit(["rev-parse", "HEAD"], { cwd: repoRoot, normalize: false }),
    runGit(["symbolic-ref", "--quiet", "--short", "HEAD"], { cwd: repoRoot, normalize: false }),
    runGit(["diff", "--name-status", "-z", "--find-renames", baseRef, "--"], {
      cwd: repoRoot,
      normalize: false,
      maxBytes,
    }),
    runGit(["ls-files", "--others", "--exclude-standard", "-z"], {
      cwd: repoRoot,
      normalize: false,
      maxBytes,
    }),
    runGit(["diff", "--binary", "--no-ext-diff", "--find-renames", baseRef, "--"], {
      cwd: repoRoot,
      normalize: false,
      maxBytes,
    }),
    runGit(["diff", "--check", baseRef, "--"], { cwd: repoRoot }),
  ]);

  const collectionErrors = [];
  for (const [label, result] of [
    ["head SHA", headShaResult],
    ["changed files", nameStatusResult],
    ["untracked files", untrackedResult],
    ["git diff", trackedPatchResult],
  ]) {
    if (result.exitCode !== 0) {
      collectionErrors.push(`${label}: ${result.stderr.trim() || result.error || `git exited ${result.exitCode}`}`);
    }
  }

  const changedFiles = nameStatusResult.exitCode === 0 ? parseNameStatus(nameStatusResult.stdout) : [];
  const untrackedFiles = untrackedResult.exitCode === 0 ? parseNulList(untrackedResult.stdout) : [];
  for (const filePath of untrackedFiles) {
    if (!changedFiles.some((entry) => entry.path === filePath)) {
      changedFiles.push({ path: filePath, status: "untracked" });
    }
  }
  changedFiles.sort((left, right) => left.path.localeCompare(right.path));

  const untrackedPatch = await collectUntrackedPatch(repoRoot, untrackedFiles, maxBytes);
  collectionErrors.push(...untrackedPatch.errors.map((error) => `untracked diff: ${error}`));
  const patch = `${trackedPatchResult.stdout}${untrackedPatch.patch}`;
  const patchHash = createHash("sha256").update(patch).digest("hex");

  const reverseApplyResult = patch.length > 0
    ? await runGit(
      ["apply", "--reverse", "--check", "--whitespace=nowarn", "-"],
      { cwd: repoRoot, input: patch, maxBytes },
    )
    : {
      command: "git apply --reverse --check --whitespace=nowarn -",
      exitCode: 1,
      signal: null,
      timedOut: false,
      truncated: false,
      stdout: "",
      stderr: "Patch is empty; there is nothing to reverse.\n",
      error: "empty-patch",
    };

  const [testResult, lintResult, dependencies, commitCountResult, ancestorResult] = await Promise.all([
    collectCommand(args.test, "test", { cwd: repoRoot, timeoutMs, maxBytes }),
    collectCommand(args.lint, "lint", { cwd: repoRoot, timeoutMs, maxBytes }),
    collectDependencies(repoRoot, baseRef, changedFiles),
    runGit(["rev-list", "--count", `${baseRef}..HEAD`], { cwd: repoRoot, normalize: false }),
    runGit(["merge-base", "--is-ancestor", baseRef, "HEAD"], { cwd: repoRoot }),
  ]);

  const headSha = headShaResult.stdout.trim();
  const headRef = headRefResult.exitCode === 0 ? headRefResult.stdout.trim() : headSha.slice(0, 12);
  const commitCount = Number.parseInt(commitCountResult.stdout.trim(), 10) || 0;
  const rollbackCommand = args["rollback-command"]
    ?? (ancestorResult.exitCode === 0 && commitCount === 1
      ? `git revert --no-edit ${headSha}`
      : `git diff --binary ${quoteShell(baseRef)} -- | git apply --reverse`);
  const rollbackVerified = resultStatus(reverseApplyResult) === "passed";
  const mission = args.mission ? await readJson(path.resolve(args.mission)) : null;

  const evidence = {
    schemaVersion: "1.0.0",
    kind: "repo-rescue-evidence",
    collectedAt: isoTimestamp(args["generated-at"]),
    repository: {
      root: repoRoot,
      name: path.basename(repoRoot),
      baseRef,
      baseSha,
      headRef,
      headSha,
    },
    intent: mission
      ? {
        id: mission.id,
        title: mission.title,
        objective: mission.objective,
        requirements: mission.requirements,
      }
      : null,
    git: {
      command: `git diff --binary --no-ext-diff --find-renames ${baseRef} --`,
      status: collectionErrors.length === 0 ? "passed" : "failed",
      changedFiles,
      untrackedFiles,
      diff: patch,
      diffSha256: patchHash,
      diffBytes: Buffer.byteLength(patch),
      diffCheck: compactResult(diffCheckResult),
    },
    dependencies,
    commands: {
      test: testResult,
      lint: lintResult,
    },
    rollback: {
      status: rollbackVerified ? "passed" : "failed",
      strategy: commitCount === 1
        ? "Revert the isolated patch commit."
        : "Reverse-apply the exact collected patch.",
      command: rollbackCommand,
      verified: rollbackVerified,
      notes: rollbackVerified
        ? "The exact collected patch passed a read-only reverse-apply check."
        : "The exact collected patch did not pass a read-only reverse-apply check.",
      reverseApplyCheck: compactResult(reverseApplyResult),
      commitsAhead: commitCount,
      baseIsAncestor: ancestorResult.exitCode === 0,
    },
    collectionErrors,
  };

  await writeJsonAtomic(args.output, evidence);
  process.stdout.write(
    `Evidence written to ${path.resolve(args.output)}\n`
    + `Patch: ${changedFiles.length} file(s), ${patchHash.slice(0, 12)}\n`
    + `Tests: ${testResult.status}; lint: ${lintResult.status}; rollback: ${evidence.rollback.status}\n`,
  );
}

main().catch((error) => {
  printCliError(error);
  if (process.env.DEBUG_REPO_RESCUE) {
    process.stderr.write(`${error.stack ?? errorMessage(error)}\n`);
  }
});
