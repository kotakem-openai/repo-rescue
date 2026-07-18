import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ignoredDirectories = new Set([".git", "node_modules"]);
const sourceExtensions = new Set([".js", ".mjs"]);
const textExtensions = new Set([".css", ".html", ".js", ".json", ".mjs"]);

async function listFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = [];

  for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
    if (ignoredDirectories.has(entry.name)) {
      continue;
    }

    const absolutePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await listFiles(absolutePath)));
    } else if (textExtensions.has(path.extname(entry.name))) {
      files.push(absolutePath);
    }
  }

  return files;
}

const files = await listFiles(root);
const errors = [];

for (const file of files) {
  const relativePath = path.relative(root, file);
  const contents = await readFile(file, "utf8");

  if (/[ \t]+$/m.test(contents)) {
    errors.push(`${relativePath}: trailing whitespace`);
  }

  if (!contents.endsWith("\n")) {
    errors.push(`${relativePath}: missing final newline`);
  }

  if (sourceExtensions.has(path.extname(file))) {
    const result = spawnSync(process.execPath, ["--check", file], {
      encoding: "utf8"
    });

    if (result.status !== 0) {
      errors.push(`${relativePath}: ${result.stderr.trim()}`);
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join("\n"));
  process.exitCode = 1;
} else {
  console.log(`lint: ${files.length} files checked, 0 errors`);
}
