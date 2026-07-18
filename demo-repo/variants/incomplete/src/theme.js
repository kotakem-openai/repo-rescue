export function createThemeController({ onChange = () => {} } = {}) {
  let theme = "light";

  return {
    get theme() {
      return theme;
    },
    toggle() {
      theme = theme === "light" ? "dark" : "light";
      onChange(theme);
      return theme;
    }
  };
}
