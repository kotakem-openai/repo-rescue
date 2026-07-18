import { spawn } from "node:child_process";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export function parseArgs(argv, {
  booleans = [],
  aliases = {},
  repeatable = [],
} = {}) {
  const booleanSet = new Set(booleans);
  const repeatableSet = new Set(repeatable);
  const result = { _: [] };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--") {
      result._.push(...argv.slice(index + 1));
      break;
    }
    if (!token.startsWith("-") || token === "-") {
      result._.push(token);
      continue;
    }

    const raw = token.replace(/^-+/, "");
    const separator = raw.indexOf("=");
    const providedName = separator === -1 ? raw : raw.slice(0, separator);
    const name = aliases[providedName] ?? providedName;
    const inlineValue = separator === -1 ? undefined : raw.slice(separator + 1);

    if (booleanSet.has(name)) {
      result[name] = inlineValue === undefined ? true : inlineValue !== "false";
      continue;
    }

    const value = inlineValue ?? argv[index + 1];
    if (value === undefined || (inlineValue === undefined && value.startsWith("--"))) {
      throw new Error(`Missing value for --${providedName}`);
    }
    if (inlineValue === undefined) {
      index += 1;
    }
    if (repeatableSet.has(name)) {
      result[name] ??= [];
      result[name].push(value);
    } else {
      result[name] = value;
    }
  }

  return result;
}

export function requireArgs(args, names) {
  const missing = names.filter((name) => !args[name]);
  if (missing.length > 0) {
    throw new Error(`Missing required option${missing.length === 1 ? "" : "s"}: ${missing.map((name) => `--${name}`).join(", ")}`);
  }
}

export async function readJson(filePath) {
  const source = await readFile(filePath, "utf8");
  try {
    return JSON.parse(source);
  } catch (error) {
    throw new Error(`Invalid JSON in ${filePath}: ${error.message}`, { cause: error });
  }
}

export async function writeJsonAtomic(filePath, value) {
  const absolute = path.resolve(filePath);
  await mkdir(path.dirname(absolute), { recursive: true });
  const temporary = `${absolute}.${process.pid}.tmp`;
  await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  await rename(temporary, absolute);
}

export function stableSort(value) {
  if (Array.isArray(value)) {
    return value.map(stableSort);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, stableSort(value[key])]),
    );
  }
  return value;
}

export function stripAnsi(value) {
  // eslint-disable-next-line no-control-regex
  return value.replace(/\u001b\[[0-?]*[ -/]*[@-~]/g, "");
}

export function normalizeOutput(value, cwd) {
  const normalized = stripAnsi(value)
    .replaceAll("\r\n", "\n")
    .replaceAll("\r", "\n")
    .replaceAll(path.resolve(cwd), "<repo>")
    .replace(/(duration_ms(?::|\s+))\s*\d+(?:\.\d+)?/g, "$1<normalized>")
    .replace(/((?:elapsed|duration|time)[=:]\s*)\d+(?:\.\d+)?\s*(ms|s)\b/gi, "$1<normalized>$2")
    .replace(/\(\d+(?:\.\d+)?ms\)/g, "(<normalized>ms)")
    .replace(/\(node:\d+\)/g, "(node:<pid>)");
  return normalized.endsWith("\n") ? normalized : `${normalized}\n`;
}

export async function runProcess(command, commandArgs, {
  cwd,
  input,
  shell = false,
  normalize = true,
  timeoutMs = 120_000,
  maxBytes = 2_000_000,
  env = {},
} = {}) {
  return await new Promise((resolve) => {
    const childEnvironment = {
      ...process.env,
      CI: "1",
      FORCE_COLOR: "0",
      NO_COLOR: "1",
      TZ: "UTC",
      ...env,
    };
    for (const [name, value] of Object.entries(childEnvironment)) {
      if (value === null || value === undefined) {
        delete childEnvironment[name];
      }
    }
    const child = spawn(command, commandArgs, {
      cwd,
      shell,
      stdio: ["pipe", "pipe", "pipe"],
      env: childEnvironment,
    });
    const stdoutChunks = [];
    const stderrChunks = [];
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let truncated = false;
    let timedOut = false;
    let spawnError = null;

    const collect = (chunks, currentBytes, chunk) => {
      const remaining = Math.max(0, maxBytes - currentBytes);
      if (remaining === 0) {
        truncated = true;
        return currentBytes;
      }
      if (chunk.length > remaining) {
        chunks.push(chunk.subarray(0, remaining));
        truncated = true;
        return maxBytes;
      }
      chunks.push(chunk);
      return currentBytes + chunk.length;
    };

    child.stdout.on("data", (chunk) => {
      stdoutBytes = collect(stdoutChunks, stdoutBytes, chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderrBytes = collect(stderrChunks, stderrBytes, chunk);
    });
    child.on("error", (error) => {
      spawnError = error;
    });

    const timeout = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
      setTimeout(() => child.kill("SIGKILL"), 1_000).unref();
    }, timeoutMs);
    timeout.unref();

    child.on("close", (exitCode, signal) => {
      clearTimeout(timeout);
      resolve({
        command: shell ? commandArgs[0] : [command, ...commandArgs].join(" "),
        exitCode,
        signal,
        timedOut,
        truncated,
        stdout: normalize
          ? normalizeOutput(Buffer.concat(stdoutChunks).toString("utf8"), cwd)
          : Buffer.concat(stdoutChunks).toString("utf8"),
        stderr: normalize
          ? normalizeOutput(Buffer.concat(stderrChunks).toString("utf8"), cwd)
          : Buffer.concat(stderrChunks).toString("utf8"),
        error: spawnError?.message ?? null,
      });
    });

    if (input !== undefined) {
      child.stdin.end(input);
    } else {
      child.stdin.end();
    }
  });
}

export async function runShell(command, options = {}) {
  return await runProcess("/bin/sh", ["-c", command], options);
}

export async function runGit(args, options = {}) {
  return await runProcess("git", args, options);
}

export function resultStatus(result) {
  return result.exitCode === 0 && !result.timedOut && !result.error ? "passed" : "failed";
}

export function compactResult(result) {
  return {
    command: result.command,
    exitCode: result.exitCode,
    signal: result.signal,
    timedOut: result.timedOut,
    truncated: result.truncated,
    stdout: result.stdout,
    stderr: result.stderr,
    error: result.error,
    status: resultStatus(result),
  };
}

export function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

export function printCliError(error) {
  process.stderr.write(`Error: ${errorMessage(error)}\n`);
  process.exitCode = 1;
}

export function quoteShell(value) {
  return `'${String(value).replaceAll("'", "'\\''")}'`;
}

export function isoTimestamp(explicit) {
  if (explicit) {
    const parsed = new Date(explicit);
    if (Number.isNaN(parsed.valueOf())) {
      throw new Error(`Invalid ISO timestamp: ${explicit}`);
    }
    return parsed.toISOString();
  }
  const sourceDateEpoch = process.env.SOURCE_DATE_EPOCH;
  if (sourceDateEpoch && /^\d+$/.test(sourceDateEpoch)) {
    return new Date(Number(sourceDateEpoch) * 1_000).toISOString();
  }
  return new Date().toISOString();
}
