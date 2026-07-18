export const THEME_STORAGE_KEY = "night-shift:theme";

function readStoredTheme(storage) {
  try {
    const storedTheme = storage?.getItem(THEME_STORAGE_KEY);
    return storedTheme === "dark" || storedTheme === "light" ? storedTheme : "light";
  } catch {
    return "light";
  }
}

function storeTheme(storage, theme) {
  try {
    storage?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // The toggle still works when storage is unavailable.
  }
}

export function createThemeController({ storage, onChange = () => {} } = {}) {
  let theme = readStoredTheme(storage);

  return {
    get theme() {
      return theme;
    },
    toggle() {
      theme = theme === "light" ? "dark" : "light";
      storeTheme(storage, theme);
      onChange(theme);
      return theme;
    }
  };
}
