import { addComment, listComments } from "./comments.ts";

const task = nt.context.task!;
const zh = nt.context.language === "zh";
const heading = zh ? "评论" : "Comments";
const count = document.querySelector("#count")!;
const list = document.querySelector("#comments")!;
const draft = document.querySelector("textarea")!;
const button = document.querySelector("button")!;
const error = document.querySelector('[role="alert"]')!;
draft.placeholder = zh ? "写评论…" : "Write a comment…";
draft.setAttribute("aria-label", heading);
button.textContent = zh ? "发表" : "Post";
let requestId = nt.id();
draft.oninput = () => {
  requestId = nt.id();
};
let revision = 0;

async function refresh() {
  const current = ++revision;
  try {
    const { comments, total } = await listComments(nt, task);
    if (current !== revision) return;
    count.textContent = heading + " (" + total + ")";
    list.replaceChildren(
      ...comments.map((comment) => {
        const row = document.createElement("article");
        const meta = document.createElement("small");
        meta.textContent = [
          comment.role === "agent"
            ? "Agent · " + comment.author
            : zh
              ? "本人"
              : "Me",
          new Date(comment.created_at).toLocaleString(),
        ].join(" · ");
        row.append(meta, comment.body);
        return row;
      }),
    );
  } catch (e) {
    if (current !== revision) return;
    count.textContent = heading;
    list.textContent = String(e);
  }
}
button.onclick = async (event) => {
  event.preventDefault();
  if (button.disabled || !draft.value.trim()) return;
  error.textContent = "";
  button.disabled = draft.disabled = true;
  try {
    await addComment(nt, task, {
      role: "user",
      author: "本人",
      body: draft.value,
      request_id: requestId,
    });
    draft.value = "";
    requestId = nt.id();
    await refresh();
  } catch (e) {
    error.textContent = String(e);
  } finally {
    button.disabled = draft.disabled = false;
  }
};
nt.on("data", refresh);
void refresh();
