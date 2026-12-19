export type Command = "check" | "bullet" | "number" | "indent" | "outdent";

export function formatLines(value: string, start: number, end: number, command: Command) {
  const from = value.slice(0, start).lastIndexOf("\n") + 1;
  const stop = value.indexOf("\n", end > start ? end - 1 : end);
  const to = stop < 0 ? value.length : stop;
  const lines = value.slice(from, to).split("\n");
  const parsed = lines.map(line => /^([ \t]*)([-*+] \[[ xX]\] |[-*+] |\d+\. )?(.*)$/.exec(line)!);
  const toggle = parsed.every(([, , marker]) => {
    if (!marker) return false;
    if (command === "check") return marker.includes("[");
    if (command === "number") return marker.includes(".");
    return marker.length === 2;
  });
  const changed = parsed.map(([line, spaces, , content], i) => {
    if (command === "indent") return "  " + line;
    if (command === "outdent") return line.replace(/^(?: {1,2}|\t)/, "");
    const marker = command === "check" ? "- [ ] " : command === "bullet" ? "- " : (i + 1) + ". ";
    return spaces + (toggle ? "" : marker) + content;
  });
  const block = changed.join("\n");
  const text = value.slice(0, from) + block + value.slice(to);
  const cursor = Math.max(from, start + changed[0].length - lines[0].length);
  return start === end
    ? { text, start: cursor, end: cursor }
    : { text, start: from, end: from + block.length };
}

type DraftSnapshot = {
  text: string;
  start: number;
  end: number;
  references: readonly string[];
};

export function draftHistory() {
  const stack: DraftSnapshot[] = [];
  return {
    get canUndo() { return stack.length > 0; },
    remember(state: DraftSnapshot) {
      const last = stack.at(-1);
      if (last?.text === state.text &&
          last.references.length === state.references.length &&
          last.references.every((id, i) => id === state.references[i])) return;
      stack.push(state);
      if (stack.length > 40) stack.shift();
    },
    undo() { return stack.pop(); },
    clear() { stack.length = 0; },
  };
}
