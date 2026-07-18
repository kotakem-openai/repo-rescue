export function createThemeController({ onChange = () => {} } = {}) {
  const theme = "light";

  return {
    get theme() {
      return theme;
    },
    toggle() {
      onChange(theme);
      return theme;
    }
  };
}
