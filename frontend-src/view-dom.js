import {
  DEFAULT_COLS,
  DEFAULT_ROWS,
  MIN_COLS,
  MIN_ROWS,
  createEl,
  createIcon,
} from "./constants.js";
import { createCloseConfirm } from "./close-confirm.js";
import { createSidebar } from "./sidebar.js";
import { FULL_STYLES } from "./styles.js";

const EST_CELL_W = 8;
const EST_CELL_H = 17;
const VIEWPORT_PAD_X = 20;
const VIEWPORT_PAD_Y = 12;

export function measureInitialGrid(container) {
  const w = container.clientWidth || 640;
  const h = container.clientHeight || 384;
  return {
    cols: Math.max(MIN_COLS, Math.floor((w - VIEWPORT_PAD_X) / EST_CELL_W)) || DEFAULT_COLS,
    rows: Math.max(MIN_ROWS, Math.floor((h - VIEWPORT_PAD_Y) / EST_CELL_H)) || DEFAULT_ROWS,
  };
}

function createCornerTools(onNew, onExpand) {
  const box = createEl("div", "term-corner");
  box.hidden = true;
  const add = createEl("button", "ico-btn");
  add.type = "button";
  add.title = "新建终端";
  add.setAttribute("aria-label", "新建终端");
  add.append(createIcon("plus"));
  add.onclick = onNew;
  const toggle = createEl("button", "ico-btn");
  toggle.type = "button";
  toggle.title = "显示终端列表";
  toggle.setAttribute("aria-label", "显示终端列表");
  toggle.append(createIcon("sidebar"));
  toggle.onclick = onExpand;
  box.append(add, toggle);
  return box;
}

function createEmptyState(onNew) {
  const wrap = createEl("div", "term-empty");
  wrap.hidden = true;
  const text = createEl("div", "", "当前没有运行中的终端");
  const btn = createEl("button", "term-empty-btn");
  btn.type = "button";
  const label = document.createTextNode("新建终端");
  btn.append(createIcon("plus"), label);
  btn.onclick = onNew;
  wrap.append(text, btn);
  return {
    el: wrap,
    setOpening(opening) {
      btn.disabled = Boolean(opening);
      text.textContent = opening ? "正在创建终端…" : "当前没有运行中的终端";
      label.textContent = opening ? "正在创建…" : "新建终端";
    },
  };
}

export function buildShellDOM(root, options) {
  root.replaceChildren(createEl("style", "", FULL_STYLES));
  const shell = createEl("main", "term-shell");
  const main = createEl("div", "term-main");
  const panesHost = createEl("div", "term-panes");
  const emptyState = createEmptyState(options.onNew);
  const errorBar = createEl("div", "term-banner");
  errorBar.hidden = true;
  const errorText = createEl("span", "term-banner-text");
  errorBar.append(errorText);
  const corner = createCornerTools(options.onNew, options.onExpandSidebar);
  const sidebar = createSidebar({
    onNew: options.onNew,
    onSplitNew: options.onSplitNew,
    onToggle: options.onCollapseSidebar,
    onSelect: options.onSelect,
    onSplitExisting: options.onSplitExisting,
    onClose: options.onClose,
  });
  const confirmClose = createCloseConfirm();
  main.append(panesHost, emptyState.el, errorBar, corner, confirmClose.el);
  shell.append(main);
  if (!options.observe) shell.append(sidebar.el);
  root.append(shell);
  return {
    shell,
    main,
    panesHost,
    empty: emptyState.el,
    setEmptyOpening: emptyState.setOpening,
    errorBar,
    errorText,
    corner,
    sidebar,
    confirmClose,
  };
}
