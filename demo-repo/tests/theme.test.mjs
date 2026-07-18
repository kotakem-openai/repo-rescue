import test from "node:test";
import assert from "node:assert/strict";

import { createThemeController } from "../src/theme.js";

test("the baseline starts in light mode", () => {
  const controller = createThemeController();

  assert.equal(controller.theme, "light");
});
