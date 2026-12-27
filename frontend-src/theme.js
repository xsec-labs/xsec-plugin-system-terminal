const LIGHT_ANSI = {
  black: "#000000",
  red: "#cd3131",
  green: "#008a00",
  yellow: "#949800",
  blue: "#0451a5",
  magenta: "#bc05bc",
  cyan: "#0598bc",
  white: "#555555",
  brightBlack: "#666666",
  brightRed: "#cd3131",
  brightGreen: "#14a814",
  brightYellow: "#b5ba00",
  brightBlue: "#0451a5",
  brightMagenta: "#bc05bc",
  brightCyan: "#0598bc",
  brightWhite: "#8c8c8c",
};

const DARK_ANSI = {
  black: "#000000",
  red: "#cd3131",
  green: "#0dbc79",
  yellow: "#e5e510",
  blue: "#2472c8",
  magenta: "#bc3fbc",
  cyan: "#11a8cd",
  white: "#e5e5e5",
  brightBlack: "#666666",
  brightRed: "#f14c4c",
  brightGreen: "#23d18b",
  brightYellow: "#f5f543",
  brightBlue: "#3b8eea",
  brightMagenta: "#d670d6",
  brightCyan: "#29b8db",
  brightWhite: "#ffffff",
};

function readToken(name, fallback) {
  const value = getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
  return value || fallback;
}

export function resolveColorMode(theme) {
  const fromEvent = theme?.["color-mode"];
  if (fromEvent === "light" || fromEvent === "dark") return fromEvent;
  const fromCss = readToken("--xsec-color-mode", "");
  if (fromCss === "light" || fromCss === "dark") return fromCss;
  if (window.matchMedia?.("(prefers-color-scheme: light)").matches) {
    return "light";
  }
  return "dark";
}

export function buildXtermTheme(mode) {
  const isLight = mode === "light";
  const background = readToken(
    "--xsec-content-surface",
    isLight ? "#ffffff" : "#19191c",
  );
  const foreground = readToken(
    "--xsec-text-primary",
    isLight ? "#1f2328" : "#e4e4e7",
  );
  const cursor = readToken(
    "--xsec-accent",
    isLight ? "#005fb8" : "#d4d4d8",
  );
  const selectionBackground = isLight
    ? "rgba(0, 95, 184, 0.22)"
    : "rgba(103, 165, 224, 0.30)";
  const selectionInactiveBackground = isLight
    ? "rgba(0, 95, 184, 0.12)"
    : "rgba(103, 165, 224, 0.16)";

  return {
    ...(isLight ? LIGHT_ANSI : DARK_ANSI),
    background,
    foreground,
    cursor,
    cursorAccent: background,
    selectionBackground,
    selectionInactiveBackground,
  };
}

export function followHostTheme(host, onChange) {
  const apply = (theme) => {
    const mode = resolveColorMode(theme);
    document.documentElement.dataset.theme = mode;
    onChange?.(mode);
  };
  apply();
  return host.onTheme?.(apply);
}
