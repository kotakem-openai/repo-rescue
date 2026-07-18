import { copyFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const variant = process.argv[2];
const variants = new Set(["incomplete", "corrected"]);

if (!variants.has(variant)) {
  console.error("Usage: node scripts/apply-variant.mjs <incomplete|corrected>");
  process.exitCode = 1;
} else {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const overlayFiles = ["src/theme.js", "tests/theme.test.mjs"];

  for (const relativePath of overlayFiles) {
    await copyFile(
      path.join(root, "variants", variant, relativePath),
      path.join(root, relativePath)
    );
  }

  console.log(`Applied ${variant} variant (${overlayFiles.join(", ")})`);
}
