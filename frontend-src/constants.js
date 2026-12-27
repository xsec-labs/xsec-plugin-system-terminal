export const MIN_COLS = 20;
export const MIN_ROWS = 4;
export const DEFAULT_COLS = 80;
export const DEFAULT_ROWS = 24;
export const MAX_SPLIT_PANES = 4;
export const RESIZE_DEBOUNCE_MS = 80;
export const READ_WAIT_MS = 1000;
export const MAX_READ_BYTES = 65536;
export const LIST_POLL_MS = 2000;
export const RESIZE_BADGE_MS = 900;
export const SCROLLBACK_LINES = 5000;
export const FONT_SIZE_PX = 13;
export const LINE_HEIGHT = 1.25;
export const MINIMUM_CONTRAST_RATIO = 4.5;
export const AUTO_COLLAPSE_WIDTH_PX = 420;
export const MAX_WRITE_CHUNK_CHARS = 60000;

export const MONO_FONT_FAMILY =
  'ui-monospace, "SF Mono", Menlo, Monaco, "Cascadia Mono", Consolas, "Liberation Mono", monospace';

export const UI_FONT_FAMILY =
  '-apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';

export const ICON_PATHS = {
  terminal:
    '<rect x="2" y="3" width="12" height="10" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.25"/>' +
    '<path d="M5 6.3 7.4 8.2 5 10.1M8.2 10.2h2.8" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>',
  bot:
    '<rect x="3" y="4.5" width="10" height="8" rx="1.8" fill="none" stroke="currentColor" stroke-width="1.25"/>' +
    '<path d="M8 2.2v2.3M6 8.3h.01M10 8.3h.01M6.3 10.5h3.4" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/>',
  plus:
    '<path d="M8 3.2v9.6M3.2 8h9.6" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/>',
  split:
    '<rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
    '<path d="M8 2.8v10.4" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  trash:
    '<path d="M3.2 4.5h9.6M6.2 4.5V3.1h3.6v1.4M4.6 4.5l.6 8.2h5.6l.6-8.2M6.8 6.8v4M9.2 6.8v4" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/>',
  sidebar:
    '<rect x="2.2" y="2.8" width="11.6" height="10.4" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.2"/>' +
    '<path d="M10.2 2.8v10.4" fill="none" stroke="currentColor" stroke-width="1.2"/>',
  refresh:
    '<path d="M12.6 8a4.6 4.6 0 1 1-1.2-3.1M12.6 3.3v2.3h-2.3" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/>',
};

export function createEl(tag, className = "", text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function createIcon(name, className = "ico") {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 16 16");
  svg.setAttribute("width", "14");
  svg.setAttribute("height", "14");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("class", className);
  svg.innerHTML = ICON_PATHS[name] ?? "";
  return svg;
}

export function errorText(error) {
  return error instanceof Error ? error.message : String(error);
}
