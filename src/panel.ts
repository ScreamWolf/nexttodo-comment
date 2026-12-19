import type { Comment } from "./comments.ts";

// A queued scroll event may run after Markdown has increased the list height.
export function followLatest(
  following: boolean,
  previousTop: number,
  top: number,
  distanceFromEnd: number,
) {
  return distanceFromEnd <= 1 || (following && top >= previousTop);
}

// A blank line separates the quoted snapshot from the new reply.
function splitReply(body: string) {
  const original = { quote: "", preview: body };
  if (!body.startsWith(">")) return original;
  const lines = body.split(/\r\n?|\n/);
  let i = 0;
  while (lines[i]?.startsWith(">")) {
    while (lines[i]?.startsWith(">")) i++;
    if (lines[i]?.trim() !== "") return original;
    while (lines[i]?.trim() === "") i++;
  }
  const preview = lines.slice(i).join("\n");
  const quote = lines.slice(0, i).map(line => line.replace(/^> ?/, "")).join("\n").trim();
  return preview && quote ? { quote, preview } : original;
}

export function commentView(
  comments: Comment[],
  language: "zh" | "en",
  limit = 1,
  warning = "",
) {
  const zh = language === "zh";
  const today = new Date().toDateString();
  const shortTime = new Intl.DateTimeFormat(language, { timeStyle: "short" });
  const clock = new Intl.DateTimeFormat(language, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const rows = comments.slice(-limit).map((comment) => ({
    id: comment.id,
    author: comment.author,
    references: comment.references ?? [],
    byline:
      comment.role === "agent"
        ? "Agent · " + comment.author
        : zh
          ? "本人"
          : "Me",
    time:
      (new Date(comment.created_at).toDateString() === today ? shortTime : clock)
        .format(comment.created_at) +
      ("edited_at" in comment && comment.edited_at != null
        ? zh
          ? " · 已编辑"
          : " · edited"
        : ""),
    markdown: comment.body,
    ...splitReply(comment.body),
  }));
  return {
    rows,
    older: comments.length - rows.length,
    warning: warning && zh ? "已跳过不兼容的评论卷，原数据已保留。" : warning,
  };
}

export function composer(
  task: string,
  send: (
    task: string,
    input: { role: "user"; author: string; body: string; references?: string[]; request_id: string },
  ) => Promise<unknown>,
  id: () => string,
) {
  let text = "";
  let references: string[] = [];
  let request: string | undefined;
  return {
    get references(): readonly string[] { return references; },
    restoreReferences(ids: readonly string[]) {
      references = [...ids];
      request = undefined;
    },
    attach(id: string) {
      if (references.includes(id)) return;
      references = [...references, id];
      request = undefined;
    },
    detach(id: string) {
      references = references.filter(ref => ref !== id);
      request = undefined;
    },
    get text() {
      return text;
    },
    write(value: string) {
      if (text !== value) request = undefined;
      text = value;
    },
    quote(author: string, body: string, language: "zh" | "en" = "zh") {
      const name = author.replace(/\s+/g, " ").trim().replace(/[\\*_[\]<>`]/g, "\\$&");
      const separator = language === "zh" ? "：" : ": ";
      const snapshot = ("**" + name + "**" + separator + splitReply(body).preview)
        .split(/\r\n?|\n/)
        .map((line) => line ? "> " + line : ">")
        .join("\n");
      this.write(snapshot + "\n\n" + text);
    },
    async post() {
      if (!text.trim()) return;
      const token = (request ??= id());
      await send(task, {
        role: "user",
        author: "本人",
        body: text,
        ...(references.length && { references }),
        request_id: token,
      });
      if (token === request) {
        text = "";
        references = [];
        request = undefined;
      }
    },
  };
}

export async function confirmDelete(
  confirm: () => Promise<boolean>,
  remove: () => Promise<unknown>,
) {
  if (await confirm()) await remove();
}

export function editor(
  task: string,
  comment_id: string,
  initial: string,
  send: (
    task: string,
    input: { comment_id: string; body: string; references?: string[]; request_id: string },
  ) => Promise<unknown>,
  id: () => string,
  initialReferences: readonly string[] = [],
) {
  const draft = composer(
    task,
    (task, { body, request_id, references }) =>
      send(task, { comment_id, body, request_id, ...(initialReferences.length || references ? { references: references ?? [] } : {}) }),
    id,
  );
  draft.write(initial);
  initialReferences.forEach(ref => draft.attach(ref));
  return draft;
}
