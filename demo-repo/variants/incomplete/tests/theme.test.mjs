import test from "node:test";
import assert from "node:assert/strict";

import { createThemeController } from "../src/theme.js";

test("the theme toggles during the current page session", () => {
  const changes = [];
  const controller = createThemeController({
    onChange: (theme) => changes.push(theme)
  });

  assert.equal(controller.toggle(), "dark");
  assert.equal(controller.toggle(), "light");
  assert.deepEqual(changes, ["dark", "light"]);
});
