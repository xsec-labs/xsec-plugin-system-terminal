import { createEl } from "./constants.js";

// 终止运行中的终端前的二次确认。默认焦点在「取消」，Esc 同取消。
export function createCloseConfirm() {
  const el = createEl("dialog", "term-confirm");
  const title = createEl("h2", "", "终止终端？");
  title.id = "term-confirm-title";
  const text = createEl("p");
  text.id = "term-confirm-text";
  el.setAttribute("aria-labelledby", title.id);
  el.setAttribute("aria-describedby", text.id);
  const actions = createEl("div", "term-confirm-actions");
  const cancel = createEl("button", "term-confirm-btn", "取消");
  cancel.type = "button";
  cancel.autofocus = true;
  cancel.onclick = () => el.close("");
  const confirm = createEl("button", "term-confirm-btn is-danger", "终止");
  confirm.type = "button";
  confirm.onclick = () => el.close("confirm");
  actions.append(cancel, confirm);
  el.append(title, text, actions);

  return {
    el,
    ask(name) {
      text.textContent = `“${name}”仍在运行，终止会结束其中的进程。`;
      el.returnValue = "";
      el.showModal();
      return new Promise((resolve) => {
        el.addEventListener("close", () => resolve(el.returnValue === "confirm"), { once: true });
      });
    },
  };
}
