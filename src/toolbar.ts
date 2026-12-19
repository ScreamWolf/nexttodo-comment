import { draftHistory, formatLines, type Command } from "./format.ts";

const tools = [
  ["check", "待办列表", "Checklist", "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM7 12l3.5 3.5L17 9"],
  ["bullet", "无序列表", "Bulleted list", "M3 5h1M3 12h1M3 19h1M9 5h12M9 12h12M9 19h12"],
  ["number", "有序列表", "Numbered list", "M2 4l2-1v6M2 9h4M2 15c0-3 5-3 4 0l-4 5h4M10 6h11M10 17h11"],
  ["outdent", "减少缩进", "Decrease indent", "M3 4h18M3 20h18M12 9h9M12 15h9M7 9l-4 3 4 3"],
  ["indent", "增加缩进", "Increase indent", "M3 4h18M3 20h18M12 9h9M12 15h9M3 9l4 3-4 3"],
  ["reference", "引用事项", "Reference task", "M10 13a5 5 0 0 0 7 .5l3-3a5 5 0 0 0-7-7L11 6M14 11a5 5 0 0 0-7-.5l-3 3a5 5 0 0 0 7 7l2-2"],
  ["undo", "撤销", "Undo", "M8 4l-5 5 5 5M3 9h12a5.5 5.5 0 0 1 0 11h-3"],
] as const;

export function setupToolbar(
  input: HTMLTextAreaElement,
  pick: () => void,
  references: () => readonly string[],
  restoreReferences: (ids: readonly string[]) => void,
) {
  const box = input.closest("footer")!;
  const bar = document.querySelector<HTMLElement>("#tools")!;
  const snapshot = () => ({
    text: input.value,
    start: input.selectionStart,
    end: input.selectionEnd,
    references: references(),
  });
  const history = draftHistory();
  const buttons = tools.map(([action, , , path]) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "link";
    button.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>`;
    button.onmousedown = e => e.preventDefault();
    button.onclick = () => {
      if (input.readOnly) return;
      if (action === "reference") return pick();
      apply(action);
    };
    bar.append(button);
    return button;
  });
  const undo = buttons.at(-1)!;
  function resize() {
    input.style.height = "auto";
    input.style.height = input.scrollHeight + "px";
    undo.disabled = !history.canUndo;
  }
  function remember() {
    history.remember(snapshot());
    undo.disabled = !history.canUndo;
  }
  function apply(action: Command | "undo") {
    const { text, start, end } = snapshot();
    let next;
    if (action === "undo") {
      next = history.undo();
      if (!next) return;
      if (next.references !== references()) restoreReferences(next.references);
    } else {
      next = formatLines(text, start, end, action);
      if (next.text === text) return;
      remember();
    }
    input.focus();
    input.value = next.text;
    input.setSelectionRange(next.start, next.end);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  }
  input.addEventListener("beforeinput", e => {
    if (!e.isComposing) remember();
  });
  input.addEventListener("compositionstart", remember);
  input.addEventListener("keydown", e => {
    if (!e.isComposing && !input.readOnly && (e.metaKey || e.ctrlKey) &&
        e.key === "z" && !e.shiftKey && history.canUndo) {
      e.preventDefault();
      apply("undo");
    }
  });
  input.addEventListener("input", resize);
  box.addEventListener("focusin", resize);
  // NextTodo observes the frame root. Changing its height during observer
  // delivery can trigger a loop error, which the host treats as a failed panel.
  let frame: number | undefined;
  function scheduleResize() {
    if (frame !== undefined) return;
    frame = requestAnimationFrame(() => {
      frame = undefined;
      resize();
    });
  }
  box.addEventListener("focusout", scheduleResize);
  new ResizeObserver(scheduleResize).observe(bar);
  resize();
  return {
    remember,
    reset() { history.clear(); resize(); },
    localize(zh: boolean) {
      buttons.forEach((button, i) => {
        button.title = tools[i][zh ? 1 : 2];
        button.setAttribute("aria-label", button.title);
      });
    },
  };
}
