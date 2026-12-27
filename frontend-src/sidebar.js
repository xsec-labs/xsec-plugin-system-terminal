import { createEl, createIcon } from "./constants.js";
import { groupMark, isSplitFull } from "./pane-set.js";

const GROUP_GLYPHS = { first: "┌", mid: "├", last: "└" };

function isAgentParty(handle) {
  const actor = handle?.last_input_by || handle?.opened_by || "";
  return actor === "agent" || actor === "subagent";
}

export function shortShellName(handle) {
  const raw = (handle?.title || "").trim();
  if (!raw) return "终端";
  const parts = raw.split(/[\\/]/);
  const base = parts[parts.length - 1] || raw;
  return base.replace(/\.exe$/i, "");
}

function buildRowTooltip(handle, profiles) {
  const lines = [handle?.title || shortShellName(handle)];
  const details = [];
  if (handle?.profile_id) {
    const label = profiles.get(handle.profile_id) || handle.profile_id;
    details.push(label);
  }
  if (handle?.cwd) details.push(handle.cwd);
  if (details.length) lines.push(details.join(" · "));
  const actor = handle?.last_input_by || handle?.opened_by || "";
  if (isAgentParty(handle)) lines.push("Agent 最近输入");
  else if (actor) lines.push("你最近输入");
  return lines.join("\n");
}

function makeIconButton(iconName, title, onClick, className = "") {
  const btn = createEl("button", `ico-btn ${className}`.trim());
  btn.type = "button";
  btn.title = title;
  btn.setAttribute("aria-label", title);
  btn.append(createIcon(iconName));
  btn.onclick = (event) => {
    event.stopPropagation();
    onClick();
  };
  return btn;
}

export function createSidebar(callbacks) {
  const aside = createEl("aside", "term-sidebar");
  aside.setAttribute("aria-label", "会话终端");

  const head = createEl("div", "sidebar-head");
  const addBtn = makeIconButton("plus", "新建终端", callbacks.onNew);
  const splitBtn = makeIconButton("split", "拆分终端", callbacks.onSplitNew);
  const collapseBtn = makeIconButton("sidebar", "收起终端列表", callbacks.onToggle);
  head.append(addBtn, splitBtn, collapseBtn);

  const list = createEl("div", "sidebar-list");
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "会话终端列表");
  aside.append(head, list);

  function render(set, profiles, busy) {
    addBtn.disabled = busy;
    splitBtn.disabled = busy || !set.selected || set.split.length >= 4;
    list.replaceChildren();
    for (const id of set.ids) {
      const handle = set.items.get(id) ?? { terminal_id: id };
      list.append(buildRow(set, handle, profiles, callbacks));
    }
  }

  return {
    el: aside,
    render,
    setVisible(visible) {
      aside.hidden = !visible;
    },
  };
}

function buildRow(set, handle, profiles, callbacks) {
  const id = handle.terminal_id;
  const active = id === set.selected;
  const mark = groupMark(set, id);
  const row = createEl("div", active ? "sidebar-row is-active" : "sidebar-row");
  row.dataset.terminalId = id;
  row.setAttribute("role", "option");
  row.setAttribute("aria-selected", String(active));

  const main = createEl("button", "sidebar-row-main");
  main.type = "button";
  main.title = buildRowTooltip(handle, profiles);
  if (mark) {
    main.append(createEl("span", "sidebar-group", GROUP_GLYPHS[mark]));
  }
  main.append(
    createIcon(isAgentParty(handle) ? "bot" : "terminal"),
    createEl("span", "sidebar-name", shortShellName(handle)),
  );
  main.onclick = () => callbacks.onSelect(id);

  const actions = createEl("div", "sidebar-actions");
  if (!isSplitFull(set, id) && set.ids.length > 1) {
    actions.append(
      makeIconButton("split", "分栏显示", () => callbacks.onSplitExisting(id)),
    );
  }
  actions.append(
    makeIconButton("trash", "终止终端", () => callbacks.onClose(id), "is-danger"),
  );
  row.append(main, actions);
  return row;
}
