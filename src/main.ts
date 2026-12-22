import { addComment, listComments, taskSnapshot, visibleTask } from "./comments.ts";
import { exportComments } from "./export.ts";
import { editComment, deleteComment } from "./mutations.ts";
import { commentView, composer, editor, confirmDelete, followLatest } from "./panel.ts";

const thread = nt.context.place === "dialog";
const main = document.querySelector("main")!;
const count = document.querySelector("#count")!;
const viewport = document.querySelector("section")!;
const list = document.querySelector("#comments")!;
const more = document.querySelector<HTMLButtonElement>("#more")!;
const openThread = document.querySelector<HTMLButtonElement>("#open")!;
const json = document.querySelector<HTMLButtonElement>("#json")!;
const md = document.querySelector<HTMLButtonElement>("#md")!;
const draft = document.querySelector<HTMLElement & { value: string }>("nt-editor")!;
const button = document.querySelector<HTMLButtonElement>("#post")!;
const error = document.querySelector('[role="alert"]')!;
const notice = document.querySelector('[role="status"]')!;
const page = 30;
let limit = thread ? page : undefined;
let revision = 0;
let language = nt.context.language;
let task = nt.context.task!;
let reply = newReply();
let heading = "";
const cancel = document.querySelector<HTMLButtonElement>("#cancel")!;
let originalDraft: typeof reply | undefined;

const selected = document.querySelector<HTMLElement>("#selected")!;
const footer = document.querySelector("footer")!;
const titles = new Map<string, string>();
const undoReference = document.querySelector<HTMLButtonElement>("#undo-reference")!;
const linkIcon = draft.querySelector('[slot="reference"]')!;
draft.addEventListener("tool", event => {
  if ((event as CustomEvent).detail.name === "reference") void pickReference();
});
undoReference.onclick = () => {
  if (draft.inert) return;
  reply.undoReference();
  drawSelected();
  draft.focus();
};
let picking = false;

function taskTitle(snapshot: ReturnType<typeof taskSnapshot>, id: string) {
  const target = snapshot.tasks.get(id);
  return target && visibleTask(snapshot.data, target) ? target.title : undefined;
}

async function pickReference() {
  if (picking || draft.inert) return;
  const active = reply;
  picking = true;
  try {
    const id = await nt.ui.pickTask();
    if (!id || active !== reply || draft.inert) return;
    const title = taskTitle(taskSnapshot(await nt.data()), id);
    if (active !== reply || draft.inert) return;
    if (title === undefined) throw Error(language === "zh" ? "无法读取该事项" : "Task unavailable");
    titles.set(id, title);
    if (reply.references.includes(id)) return;
    reply.attach(id);
    drawSelected();
  } catch (e) {
    if (active === reply) error.textContent = String(e);
  } finally {
    picking = false;
    if (active === reply && !draft.inert) draft.focus();
  }
}

function reference(id: string, removable: boolean) {
  const wrap = document.createElement("div");
  wrap.className = "reference";
  const title = titles.get(id);
  const zh = language === "zh";
  if (!removable && title !== undefined) {
    const card = document.createElement("nt-task");
    card.setAttribute("task", id);
    card.setAttribute("role", "link");
    card.setAttribute("aria-label", title);
    card.tabIndex = 0;
    card.onkeydown = e => { if (e.key === "Enter") card.click(); };
    wrap.append(card);
  } else {
    const label = document.createElement("span");
    label.textContent = title ?? (zh ? "事项不可用" : "Task unavailable");
    wrap.append(label);
  }
  if (removable) {
    const remove = document.createElement("button");
    remove.className = "link";
    remove.textContent = "×";
    remove.setAttribute("aria-label", (zh ? "移除引用 " : "Remove reference ") + (title ?? ""));
    remove.onclick = () => {
      if (draft.inert) return;
      reply.detach(id);
      drawSelected();
      draft.focus();
    };
    wrap.append(remove);
  }
  return wrap;
}

function updateExpansion() {
  footer.classList.toggle("filled", !!draft.value || !!reply.references.length || reply.canUndoReference || !!originalDraft);
}

function drawSelected() {
  undoReference.hidden = !reply.canUndoReference;
  selected.replaceChildren(...reply.references.map(id => reference(id, true)));
  updateExpansion();
}

function showDraft() {
  draft.value = reply.text;
  drawSelected();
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

function actionsMenu(article: HTMLElement, id: string, author: string, body: string, refs: string[]) {
  const zh = language === "zh";
  const menu = document.createElement("button");
  menu.className = "link";
  menu.setAttribute("aria-label", zh ? "评论操作" : "Comment actions");
  menu.onclick = () => openMenu(menu);
  article.oncontextmenu = (event) => {
    if (
      event.defaultPrevented || event.shiftKey || originalDraft || draft.inert ||
      document.getSelection()?.toString() ||
      event.composedPath().some((node) => node instanceof HTMLAnchorElement)
    ) return;
    event.preventDefault();
    if (menu.disabled) return;
    if (!event.clientX && !event.clientY) return void openMenu(menu);
    // The host positions its dropdown using an element's viewport bounds.
    const anchor = document.createElement("span");
    anchor.style.cssText = `position:fixed;left:${event.clientX}px;top:${event.clientY}px;width:1px;height:1px;pointer-events:none`;
    document.body.append(anchor);
    void openMenu(anchor).finally(() => anchor.remove());
  };
  async function openMenu(at: HTMLElement) {
    if (draft.inert || originalDraft || menu.disabled) return;
    const target = task;
    menu.disabled = true;
    error.textContent = "";
    try {
      const choice = await nt.ui.choose(
        [
          { value: "quote", label: zh ? "引用回复" : "Quote reply" },
          { value: "edit", label: zh ? "编辑" : "Edit" },
          { value: "delete", label: zh ? "删除" : "Delete" },
        ],
        { at },
      );
      if (task !== target || !menu.isConnected || draft.inert || originalDraft) return;
      if (choice === "quote") {
        reply.quote(author, body, language);
        showDraft();
        draft.focus();
      } else if (choice === "edit") {
        originalDraft = reply;
        reply = editor(
          target,
          id,
          body,
          (taskId, input) => editComment(nt, taskId, input),
          () => nt.id(),
          refs,
        );
        showDraft();
        draft.focus();
      } else if (choice === "delete") {
        await confirmDelete(
          () => nt.ui.confirm(zh ? "确定删除这条评论？" : "Delete this comment?"),
          async () => {
            if (task !== target) return;
            await deleteComment(nt, target, { comment_id: id, request_id: nt.id() });
            if (task === target) await refresh();
          },
        );
      }
    } catch (e) {
      if (task === target) error.textContent = String(e);
    } finally {
      menu.disabled = false;
    }
  }
  return menu;
}

let follow = true;
let lastTop = 0;
function scrollToLatest() {
  viewport.scrollTop = viewport.scrollHeight;
  lastTop = viewport.scrollTop;
}
if (thread) {
  viewport.tabIndex = 0;
  viewport.onscroll = () => {
    const top = Math.max(0, viewport.scrollTop);
    follow = followLatest(follow, lastTop, top, viewport.scrollHeight - top - viewport.clientHeight);
    lastTop = top;
  };
  const resize = new ResizeObserver(() => {
    if (follow) scrollToLatest();
  });
  resize.observe(list);
  resize.observe(viewport);
}

function showDiscussion(visible: boolean) {
  viewport.hidden = !visible;
  openThread.hidden = thread || !visible;
}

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
  undoReference.textContent = zh ? "撤销引用操作" : "Undo reference change";
  linkIcon.setAttribute("aria-label", zh ? "引用事项" : "Reference task");
  heading = zh ? "评论" : "Comments";
  count.textContent = heading;
  viewport.setAttribute("aria-label", heading);
  draft.setAttribute("placeholder", zh
    ? "写评论，支持 Markdown…"
    : "Write a comment in Markdown…");
  draft.setAttribute("aria-label", heading);
  updateControls();
  openThread.textContent = zh ? "全部评论 ›" : "All comments ›";
  json.textContent = zh ? "导出 JSON" : "Export JSON";
  md.textContent = zh ? "导出 Markdown" : "Export Markdown";
  more.textContent = zh ? "查看更早的评论" : "Show older comments";
}

const renderedSource = new WeakMap<Element, string>();

function quoteCard(source: string) {
  const card = document.createElement("blockquote");
  const summary = document.createElement("span");
  card.append(summary);
  // Parse in an inert template. Only plain text is shown in the card.
  void nt.format.markdown(source).then((html) => {
    const template = document.createElement("template");
    template.innerHTML = html;
    for (const block of template.content.querySelectorAll("p, li, br, pre, tr, td, h1, h2, h3, h4, h5, h6"))
      block.after(" ");
    for (const image of template.content.querySelectorAll("img"))
      image.replaceWith(image.alt || " ");
    summary.textContent = template.content.textContent?.replace(/\s+/g, " ").trim() || source;
    card.title = summary.textContent;
  }).catch(() => {
    summary.textContent = source;
  });
  return card;
}

async function refresh(position: "latest" | "older" | "keep" = "keep") {
  const current = ++revision;
  const zh = language === "zh";
  try {
    const snapshot = taskSnapshot(await nt.data());
    if (current !== revision) return;
    const { comments, total, warning } = await listComments(nt, task, snapshot);
    if (current !== revision) return;
    const {
      rows,
      older,
      warning: message,
    } = commentView(comments, language, limit, warning);
    const ids = new Set([...reply.references, ...rows.flatMap(row => row.references)]);
    if (ids.size) {
      for (const id of ids) {
        const title = taskTitle(snapshot, id);
        if (title !== undefined) titles.set(id, title);
        else titles.delete(id);
      }
      drawSelected();
    }
    showDiscussion(thread || total > 0);
    notice.textContent = message;
    const offset = viewport.scrollHeight - viewport.scrollTop;
    const existing = new Map(
      Array.from(list.querySelectorAll<HTMLElement>(":scope > article"), (el) => [el.getAttribute("data-id"), el]),
    );
    count.textContent = total || thread ? heading + " (" + total + ")" : heading;
    more.hidden = !thread || !older;
    list.replaceChildren(
      ...rows.map((row) => {
        const article =
          existing.get(row.id) ?? document.createElement("article");
        article.setAttribute("data-id", row.id);
        const key = JSON.stringify([row.markdown, row.references.map(id => [id, titles.get(id)])]);
        if (
          article.firstElementChild?.firstElementChild?.textContent ===
            row.byline + row.time &&
          article.getAttribute("lang") === language &&
          renderedSource.get(article) === key
        )
          return article;
        renderedSource.set(article, key);
        article.replaceChildren();
        const meta = document.createElement("small");
        const author = document.createElement("b");
        author.textContent = row.byline;
        article.setAttribute("lang", language);
        const label = document.createElement("span");
        label.append(author, row.time);
        meta.append(label, actionsMenu(article, row.id, row.author, row.markdown, row.references));
        const markdown = document.createElement("nt-markdown");
        markdown.setAttribute("text", row.preview);
        article.append(meta);
        if (row.quote) article.append(quoteCard(row.quote));
        article.append(markdown);
        for (const id of thread ? row.references : row.references.slice(0, 1))
          article.append(reference(id, false));
        if (!thread && row.references.length > 1) {
          const remaining = document.createElement("button");
          remaining.className = "link remaining";
          remaining.textContent = zh ? "另有 " + (row.references.length - 1) + " 条引用" : "+" + (row.references.length - 1) + " more";
          remaining.onclick = () => openThread.click();
          article.append(remaining);
        }
        return article;
      }),
    );
    if (!thread) return;
    if (!total) list.textContent = zh ? "暂无评论" : "No comments yet";
    if (position !== "keep") follow = position === "latest";
    if (follow) scrollToLatest();
    else if (position === "older")
      viewport.scrollTop = viewport.scrollHeight - offset;
  } catch (e) {
    if (current !== revision) return;
    showDiscussion(true);
    more.hidden = true;
    notice.textContent = "";
    count.textContent = heading;
    list.textContent =
      (zh ? "无法读取评论：" : "Could not load comments. ") + String(e);
  }
}

main.classList.toggle("thread", thread);
if (!thread) {
  const root = document.documentElement;
  const insets = getComputedStyle(root);
  root.style.setProperty("--panel-top", insets.paddingTop);
  root.style.setProperty("--panel-bottom", insets.paddingBottom);
  root.classList.add("detail");
}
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
    await nt.ui.dialog("thread", { title: language === "zh" ? "全部评论" : "All comments" });
    await refresh("latest");
  } catch (e) {
    error.textContent = String(e);
  }
};
more.onclick = () => {
  limit = (limit ?? page) + page;
  void refresh("older");
};

draft.oninput = () => {
  reply.write(draft.value);
  updateExpansion();
  button.disabled = !draft.value.trim();
  error.textContent = "";
};
button.onclick = async () => {
  if (button.disabled) return;
  const active = reply;
  error.textContent = "";
  cancel.disabled = button.disabled = draft.inert = true;
  try {
    await active.post();
    if (active !== reply) return;
    if (originalDraft) {
      cancel.disabled = draft.inert = false;
      finishEdit();
      await refresh();
      return;
    }
    showDraft();
    if (!draft.value) button.blur();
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
      cancel.disabled = draft.inert = false;
    }
  }
};

nt.on("context", (context) => {
  if (context.task !== task) {
    task = context.task!;
    showDiscussion(thread);
    follow = true;
    originalDraft = undefined;
    cancel.disabled = false;
    reply = newReply();
    limit = thread ? page : undefined;
    titles.clear();
    showDraft();
    draft.inert = false;
    button.disabled = more.hidden = true;
    list.textContent = error.textContent = notice.textContent = "";
  }
  language = context.language;
  localize();
  void refresh();
});
nt.on("data", () => void refresh());
localize();
// Setting the initial value lets nt-editor fit before the host observes panel height.
showDraft();
void refresh("latest");
