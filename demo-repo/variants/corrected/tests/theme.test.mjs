import test from "node:test";
import assert from "node:assert/strict";

import {
  createThemeController,
  THEME_STORAGE_KEY
} from "../src/theme.js";

function createMemoryStorage() {
  const values = new Map();

  return {
    getItem(key) {
      return values.get(key) ?? null;
    },
    setItem(key, value) {
      values.set(key, String(value));
    }
  };
}

test("the selected theme survives a simulated page reload", () => {
  const storage = createMemoryStorage();
  const firstPageLoad = createThemeController({ storage });

  assert.equal(firstPageLoad.theme, "light");
  assert.equal(firstPageLoad.toggle(), "dark");
  assert.equal(storage.getItem(THEME_STORAGE_KEY), "dark");

  const reloadedPage = createThemeController({ storage });

  assert.equal(reloadedPage.theme, "dark");
});
