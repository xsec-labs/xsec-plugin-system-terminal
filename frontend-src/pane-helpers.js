import {
  DEFAULT_COLS,
  DEFAULT_ROWS,
  MIN_COLS,
  MIN_ROWS,
  createEl,
  createIcon,
} from "./constants.js";

const REPLAY_QUERY_RE =
  /\x1b\[(?:[?>=]?[0-9;]*[cn])|\x1b\](?:10|11|12);?\?(?:\x07|\x1b\\)/g;

export function stripReplayQueries(chunk) {
  return chunk.replace(REPLAY_QUERY_RE, "");
}

export function clampGrid(dims) {
  return {
    cols: Math.max(MIN_COLS, Math.floor(dims?.cols || DEFAULT_COLS)),
    rows: Math.max(MIN_ROWS, Math.floor(dims?.rows || DEFAULT_ROWS)),
  };
}

export function createKeyFilter(term) {
  return (event) => {
    if (event.type !== "keydown") return true;
    const key = event.key.toLowerCase();
    if (event.key === "Tab" && event.shiftKey) return false;
    if (event.metaKey && !event.ctrlKey && !event.altKey) {
      if (key === "c" && term.hasSelection()) return false;
      if (key === "v") return false;
      if (key === "k") {
        term.clear();
        return false;
      }
      return true;
    }
    if (event.ctrlKey && event.shiftKey && (key === "c" || key === "v")) {
      return false;
    }
    if (event.ctrlKey && !event.shiftKey && key === "c" && term.hasSelection()) {
      return false;
    }
    return true;
  };
}

export function createBanner(onReconnect) {
  const el = createEl("div", "term-banner");
  el.hidden = true;
  const text = createEl("span", "term-banner-text");
  const reconnect = createEl("button", "term-banner-btn");
  reconnect.type = "button";
  reconnect.append(createIcon("refresh"), document.createTextNode("重新连接"));
  reconnect.hidden = true;
  reconnect.onclick = onReconnect;
  el.append(text, reconnect);
  return { el, text, reconnect };
}
