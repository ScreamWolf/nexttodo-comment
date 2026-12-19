import { addComment, listComments } from "./comments.ts";
import { exportComments } from "./export.ts";
import { editComment, deleteComment } from "./mutations.ts";
import { commentView, composer, editor, confirmDelete } from "./panel.ts";

const thread = nt.context.place === "dialog";
const main = document.querySelector("main")!;
const count = document.querySelector("#count")!;
const viewport = document.querySelector("section")!;
const list = document.querySelector("#comments")!;
const more = document.querySelector<HTMLButtonElement>("#more")!;
const openThread = document.querySelector<HTMLButtonElement>("#open")!;
const json = document.querySelector<HTMLButtonElement>("#json")!;
const md = document.querySelector<HTMLButtonElement>("#md")!;
const draft = document.querySelector("textarea")!;
const button = document.querySelector<HTMLButtonElement>("#post")!;
const error = document.querySelector('[role="alert"]')!;
const notice = document.querySelector('[role="status"]')!;
const page = 30;
let limit = thread ? page : 3;
let revision = 0;
let language = nt.context.language;
let task = nt.context.task!;
let reply = newReply();
let heading = "";
const cancel = document.querySelector<HTMLButtonElement>("#cancel")!;
let originalDraft: typeof reply | undefined;

function showDraft() {
  draft.value = reply.text;
  button.disabled = !reply.text.trim();
  error.textContent = "";
  updateControls();
}

function finishEdit() {
  if (!originalDraft) return;
  reply = originalDraft;
  originalDraft = undefined;
  showDraft();
}
cancel.onclick = finishEdit;

function controls(id: string, body: string) {
  const zh = language === "zh";
  const edit = document.createElement("button");
  const remove = document.createElement("button");
  edit.className = remove.className = "link";
  edit.textContent = zh ? "编辑" : "Edit";
  remove.textContent = zh ? "删除" : "Delete";
  edit.onclick = () => {
    if (draft.readOnly || originalDraft) return;
    originalDraft = reply;
    reply = editor(
      task,
      id,
      body,
      (target, input) => editComment(nt, target, input),
      () => nt.id(),
    );
    showDraft();
    draft.focus();
  };
  remove.onclick = async () => {
    if (draft.readOnly || originalDraft || remove.disabled) return;
    const target = task;
    remove.disabled = true;
    error.textContent = "";
    try {
      await confirmDelete(
        () => nt.ui.confirm(zh ? "确定删除这条评论？" : "Delete this comment?"),
        async () => {
          if (task !== target) return;
          await deleteComment(nt, target, {
            comment_id: id,
            request_id: nt.id(),
          });
          if (task === target) await refresh();
        },
      );
    } catch (e) {
      if (task === target) error.textContent = String(e);
    } finally {
      remove.disabled = false;
    }
  };
  return [edit, remove];
}

// The host renders Markdown asynchronously. Follow it only while reading the end.
let follow = true;
viewport.onscroll = () => {
  follow =
    viewport.scrollHeight - viewport.scrollTop <= viewport.clientHeight + 1;
};
new ResizeObserver(() => {
  if (follow) viewport.scrollTop = viewport.scrollHeight;
}).observe(list);

function newReply() {
  return composer(
    task,
    (id, input) => addComment(nt, id, input),
    () => nt.id(),
  );
}

function updateControls() {
  const zh = language === "zh";
  button.textContent = originalDraft
    ? zh
      ? "保存"
      : "Save"
    : zh
      ? "发表"
      : "Post";
  cancel.hidden = !originalDraft;
  cancel.textContent = zh ? "取消" : "Cancel";
  main.classList.toggle("editing", !!originalDraft);
}

function localize() {
  const zh = language === "zh";
  document.documentElement.lang = language;
  heading = zh ? "评论" : "Comments";
  count.textContent = heading;
  viewport.setAttribute("aria-label", heading);
  draft.placeholder = zh
    ? "写评论，支持 Markdown…"
    : "Write a comment in Markdown…";
  draft.setAttribute("aria-label", heading);
  updateControls();
  openThread.textContent = zh ? "查看全部" : "View all";
  json.textContent = zh ? "导出 JSON" : "Export JSON";
  md.textContent = zh ? "导出 Markdown" : "Export Markdown";
  more.textContent = zh ? "查看更早的评论" : "Show older comments";
}

async function refresh(position: "latest" | "older" | "keep" = "keep") {
  const current = ++revision;
  const zh = language === "zh";
  try {
    const { comments, total, warning } = await listComments(nt, task);
    if (current !== revision) return;
    const {
      rows,
      older,
      warning: message,
    } = commentView(comments, language, limit, warning);
    notice.textContent = message;
    const offset = viewport.scrollHeight - viewport.scrollTop;
    const existing = new Map(
      Array.from(list.children, (el) => [el.getAttribute("data-id"), el]),
    );
    count.textContent = heading + " (" + total + ")";
    more.hidden = !thread || !older;
    list.replaceChildren(
      ...rows.map((row) => {
        const article =
          existing.get(row.id) ?? document.createElement("article");
        article.setAttribute("data-id", row.id);
        if (
          article.firstElementChild?.firstElementChild?.textContent ===
            row.byline + row.time &&
          article.getAttribute("lang") === language &&
          article.lastElementChild?.getAttribute("text") === row.markdown
        )
          return article;
        article.replaceChildren();
        const meta = document.createElement("small");
        const author = document.createElement("b");
        author.textContent = row.byline;
        article.setAttribute("lang", language);
        const label = document.createElement("span");
        label.append(author, row.time);
        meta.append(label, ...controls(row.id, row.markdown));
        const markdown = document.createElement("nt-markdown");
        markdown.setAttribute("text", row.markdown);
        article.append(meta, markdown);
        return article;
      }),
    );
    if (!total) list.textContent = zh ? "暂无评论" : "No comments yet";
    if (position !== "keep") follow = position === "latest";
    if (follow) viewport.scrollTop = viewport.scrollHeight;
    else if (position === "older")
      viewport.scrollTop = viewport.scrollHeight - offset;
  } catch (e) {
    if (current !== revision) return;
    more.hidden = true;
    notice.textContent = "";
    count.textContent = heading;
    list.textContent =
      (zh ? "无法读取评论：" : "Could not load comments. ") + String(e);
  }
}

main.classList.toggle("thread", thread);
openThread.hidden = thread;
json.hidden = md.hidden = !thread;
json.onclick = () => save("json");
md.onclick = () => save("md");

async function save(format: "json" | "md") {
  const active = task;
  json.disabled = md.disabled = true;
  error.textContent = "";
  try {
    await exportComments(nt, active, format);
  } catch (e) {
    if (active === task)
      error.textContent =
        (language === "zh" ? "导出失败。" : "Export failed. ") + String(e);
  } finally {
    json.disabled = md.disabled = false;
  }
}

openThread.onclick = async () => {
  try {
    await nt.ui.dialog("thread", { title: heading });
    await refresh("latest");
  } catch (e) {
    error.textContent = String(e);
  }
};
more.onclick = () => {
  limit += page;
  void refresh("older");
};

draft.oninput = () => {
  reply.write(draft.value);
  button.disabled = !draft.value.trim();
  error.textContent = "";
};
button.onclick = async () => {
  if (button.disabled) return;
  const active = reply;
  error.textContent = "";
  cancel.disabled = button.disabled = draft.readOnly = true;
  try {
    await active.post();
    if (active !== reply) return;
    if (originalDraft) {
      cancel.disabled = draft.readOnly = false;
      finishEdit();
      await refresh();
      return;
    }
    draft.value = active.text;
    await refresh("latest");
  } catch (e) {
    if (active === reply)
      error.textContent =
        (language === "zh"
          ? "保存失败，草稿已保留。"
          : "Save failed. Draft kept. ") + String(e);
  } finally {
    if (active === reply) {
      button.disabled = !draft.value.trim();
      cancel.disabled = draft.readOnly = false;
    }
  }
};

nt.on("context", (context) => {
  if (context.task !== task) {
    task = context.task!;
    follow = true;
    originalDraft = undefined;
    cancel.disabled = false;
    reply = newReply();
    limit = thread ? page : 3;
    draft.value = "";
    draft.readOnly = false;
    button.disabled = more.hidden = true;
    list.textContent = error.textContent = notice.textContent = "";
  }
  language = context.language;
  localize();
  void refresh();
});
nt.on("data", () => void refresh());
localize();
void refresh("latest");
