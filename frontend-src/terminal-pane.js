import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import {
  FONT_SIZE_PX,
  LINE_HEIGHT,
  MAX_READ_BYTES,
  MAX_WRITE_CHUNK_CHARS,
  MINIMUM_CONTRAST_RATIO,
  MONO_FONT_FAMILY,
  READ_WAIT_MS,
  RESIZE_BADGE_MS,
  RESIZE_DEBOUNCE_MS,
  SCROLLBACK_LINES,
  createEl,
  errorText,
} from "./constants.js";
import {
  clampGrid,
  createBanner,
  createKeyFilter,
  stripReplayQueries,
} from "./pane-helpers.js";
import { buildXtermTheme } from "./theme.js";

function showBanner(p, message, showReconnect = false) {
  p.banner.text.textContent = message;
  p.banner.el.classList.toggle("is-warn", showReconnect);
  p.banner.reconnect.hidden = !showReconnect;
  p.banner.el.hidden = !message;
}

function showSizeBadge(p, size) {
  p.badge.textContent = `${size.cols} × ${size.rows}`;
  p.badge.classList.add("is-visible");
  clearTimeout(p.badgeTimer);
  p.badgeTimer = setTimeout(() => {
    p.badge.classList.remove("is-visible");
  }, RESIZE_BADGE_MS);
}

function enqueueWrite(p, data) {
  if (p.observe || p.ended || p.disconnected || p.disposed || !data) return;
  for (let i = 0; i < data.length; i += MAX_WRITE_CHUNK_CHARS) {
    const slice = data.slice(i, i + MAX_WRITE_CHUNK_CHARS);
    p.inputQueue = p.inputQueue
      .then(() => {
        if (p.disposed || p.ended) return undefined;
        return p.host.request("host.terminal.write", {
          terminalId: p.terminalId,
          data: slice,
        });
      })
      .catch((err) => showBanner(p, `写入终端失败：${errorText(err)}`));
  }
}

function sendResize(p, size, showBadge) {
  if (p.observe || p.ended || p.disposed) return;
  if (p.lastSize?.cols === size.cols && p.lastSize?.rows === size.rows) return;
  const hadSize = Boolean(p.lastSize);
  p.lastSize = size;
  if (showBadge && hadSize) showSizeBadge(p, size);
  p.resizeQueue = p.resizeQueue
    .then(async () => {
      if (p.disposed || p.ended) return;
      await p.host.request("host.terminal.resize", {
        terminalId: p.terminalId,
        cols: size.cols,
        rows: size.rows,
      });
    })
    .catch((err) => {
      if (p.lastSize === size) p.lastSize = undefined;
      showBanner(p, `调整终端尺寸失败：${errorText(err)}`);
    });
}

function fitPane(p, showBadge = false) {
  if (p.disposed || !p.opened) return clampGrid(undefined);
  if (p.viewport.clientWidth <= 0 || p.viewport.clientHeight <= 0) {
    return clampGrid({ cols: p.term.cols, rows: p.term.rows });
  }
  p.fitAddon.fit();
  const size = clampGrid({ cols: p.term.cols, rows: p.term.rows });
  sendResize(p, size, showBadge);
  return size;
}

function applyReadResult(p, result) {
  if (result.read_error) {
    p.disconnected = true;
    console.warn("system-terminal.read.failed", { terminalId: p.terminalId });
    showBanner(p, `终端输出读取失败：${result.read_error}`, true);
    return false;
  }
  if (result.truncated) {
    p.term.write("\r\n\x1b[2m[较早的终端历史已被缓存淘汰]\x1b[0m\r\n");
  }
  if (result.data) {
    const chunk = p.replaying ? stripReplayQueries(result.data) : result.data;
    p.term.write(chunk);
  }
  p.cursor = result.next_cursor;
  if (!result.has_more) p.replaying = false;
  if (result.state && result.state !== "running") {
    p.ended = true;
    p.term.options.disableStdin = true;
    p.term.options.cursorBlink = false;
    p.onExited?.(p.terminalId, result);
    return false;
  }
  return true;
}

async function readLoop(p) {
  if (p.disposed || p.reading || p.ended) return;
  p.reading = true;
  try {
    const result = await p.host.request("host.terminal.read", {
      terminalId: p.terminalId,
      cursor: p.cursor,
      maxBytes: MAX_READ_BYTES,
      waitMs: READ_WAIT_MS,
    });
    if (p.disposed) return;
    if (applyReadResult(p, result)) {
      queueMicrotask(() => void readLoop(p));
    }
  } catch (err) {
    if (p.disposed) return;
    p.disconnected = true;
    console.warn("system-terminal.read.failed", { terminalId: p.terminalId });
    showBanner(p, `读取终端失败：${errorText(err)}`, true);
  } finally {
    p.reading = false;
  }
}

async function reconnectPane(p) {
  if (p.disposed || p.ended) return;
  console.info("system-terminal.reconnect", { terminalId: p.terminalId });
  p.banner.reconnect.disabled = true;
  try {
    await p.host.request("host.terminal.attach", { terminalId: p.terminalId });
    if (p.disposed) return;
    p.disconnected = false;
    showBanner(p, "");
    fitPane(p, false);
    void readLoop(p);
  } catch (err) {
    console.warn("system-terminal.reconnect.failed", { terminalId: p.terminalId });
    showBanner(p, `重新连接终端失败：${errorText(err)}`, true);
  } finally {
    p.banner.reconnect.disabled = false;
  }
}

async function startPane(p, options = {}) {
  if (!p.opened) {
    p.term.open(p.viewport);
    p.opened = true;
    p.observer = new ResizeObserver(() => {
      clearTimeout(p.resizeTimer);
      p.resizeTimer = setTimeout(() => fitPane(p, true), RESIZE_DEBOUNCE_MS);
    });
    p.observer.observe(p.viewport);
    p.term.onData((data) => enqueueWrite(p, data));
    p.viewport.addEventListener("mousedown", () => p.onFocus?.(p.terminalId));
  }
  if (!options.skipAttach) {
    const handle = await p.host.request("host.terminal.attach", {
      terminalId: p.terminalId,
    });
    if (p.disposed) {
      await p.host.request("host.terminal.detach", { terminalId: p.terminalId });
      return;
    }
    p.ended = Boolean(handle?.state && handle.state !== "running");
    if (p.ended) p.term.options.disableStdin = true;
  } else {
    p.replaying = false;
  }
  requestAnimationFrame(() => fitPane(p, false));
  void readLoop(p);
}

async function disposePane(p) {
  if (p.disposed) return;
  p.disposed = true;
  clearTimeout(p.resizeTimer);
  clearTimeout(p.badgeTimer);
  p.observer?.disconnect();
  p.term.dispose();
  p.root.remove();
  try {
    await p.host.request("host.terminal.detach", { terminalId: p.terminalId });
  } catch (err) {
    console.warn("system-terminal.detach.failed", {
      terminalId: p.terminalId,
      reason: errorText(err),
    });
  }
}

export function createTerminalPane(options) {
  const { host, terminalId, mode, observe, onFocus, onExited } = options;
  const root = createEl("section", "term-pane");
  root.dataset.terminalId = terminalId;
  root.setAttribute("aria-label", "系统终端");
  const wrap = createEl("div", "term-viewport-wrap");
  const viewport = createEl("div", "term-viewport");
  wrap.append(viewport);
  const badge = createEl("div", "term-size-badge");
  const term = new Terminal({
    cursorBlink: !observe,
    cursorStyle: "block",
    cursorInactiveStyle: "outline",
    disableStdin: Boolean(observe),
    fontFamily: MONO_FONT_FAMILY,
    fontSize: FONT_SIZE_PX,
    lineHeight: LINE_HEIGHT,
    scrollback: SCROLLBACK_LINES,
    minimumContrastRatio: MINIMUM_CONTRAST_RATIO,
    allowProposedApi: false,
    theme: buildXtermTheme(mode),
  });
  const fitAddon = new FitAddon();
  term.loadAddon(fitAddon);
  term.attachCustomKeyEventHandler(createKeyFilter(term));

  const p = {
    host,
    terminalId,
    observe: Boolean(observe),
    onFocus,
    onExited,
    root,
    viewport,
    badge,
    banner: null,
    term,
    fitAddon,
    cursor: undefined,
    replaying: true,
    reading: false,
    ended: false,
    disconnected: false,
    disposed: false,
    opened: false,
    lastSize: undefined,
    resizeTimer: 0,
    badgeTimer: 0,
    inputQueue: Promise.resolve(),
    resizeQueue: Promise.resolve(),
    observer: undefined,
  };
  p.banner = createBanner(() => void reconnectPane(p));
  root.append(wrap, badge, p.banner.el);

  return {
    id: terminalId,
    el: root,
    start: (opts) => startPane(p, opts),
    fit: (showBadge = false) => fitPane(p, showBadge),
    focus: () => {
      if (!p.disposed && p.opened) p.term.focus();
    },
    setDimmed: (dimmed) => root.classList.toggle("is-dimmed", Boolean(dimmed)),
    setTheme: (nextMode) => {
      if (!p.disposed) p.term.options.theme = buildXtermTheme(nextMode);
    },
    dispose: () => disposePane(p),
  };
}
