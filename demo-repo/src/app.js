import { createThemeController } from "./theme.js";

const root = document.documentElement;
const toggle = document.querySelector("#theme-toggle");
const toggleLabel = toggle.querySelector(".toggle-label");
const toggleThumb = toggle.querySelector(".toggle-thumb");
const status = document.querySelector("#theme-status");

function renderTheme(theme) {
  const isDark = theme === "dark";

  root.dataset.theme = theme;
  toggle.setAttribute("aria-pressed", String(isDark));
  toggleLabel.textContent = isDark ? "Use light mode" : "Use dark mode";
  toggleThumb.textContent = isDark ? "☾" : "☀";
  status.textContent = `${isDark ? "Dark" : "Light"} mode is active`;
}

const controller = createThemeController({
  storage: window.localStorage,
  onChange: renderTheme
});

renderTheme(controller.theme);
toggle.addEventListener("click", () => controller.toggle());
