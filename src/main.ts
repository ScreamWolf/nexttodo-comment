import { addComment, listComments } from "./comments.ts";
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
const draft = document.querySelector("textarea")!;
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

function actionsMenu(article: HTMLElement, id: string, author: string, body: string) {
  const zh = language === "zh";
  const menu = document.createElement("button");
  menu.className = "link";
  menu.setAttribute("aria-label", zh ? "评论操作" : "Comment actions");
  menu.onclick = () => openMenu(menu);
  article.oncontextmenu = (event) => {
    if (
      event.defaultPrevented || event.shiftKey || originalDraft || draft.readOnly ||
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
    if (draft.readOnly || originalDraft || menu.disabled) return;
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
      if (task !== target || !menu.isConnected || draft.readOnly || originalDraft) return;
      if (choice === "quote") {
        reply.quote(author, body, language);
        showDraft();
        draft.focus();
        draft.setSelectionRange(draft.value.length, draft.value.length);
        draft.scrollTop = draft.scrollHeight;
      } else if (choice === "edit") {
        originalDraft = reply;
        reply = editor(
          target,
          id,
          body,
          (taskId, input) => editComment(nt, taskId, input),
          () => nt.id(),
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
  heading = zh ? "评论" : "Comments";
  count.textContent = heading;
  viewport.setAttribute("aria-label", heading);
  draft.placeholder = zh
    ? "写评论，支持 Markdown…"
    : "Write a comment in Markdown…";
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
    const { comments, total, warning } = await listComments(nt, task);
    if (current !== revision) return;
    const {
      rows,
      older,
      warning: message,
    } = commentView(comments, language, limit, warning);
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
        if (
          article.firstElementChild?.firstElementChild?.textContent ===
            row.byline + row.time &&
          article.getAttribute("lang") === language &&
          renderedSource.get(article) === row.markdown
        )
          return article;
        renderedSource.set(article, row.markdown);
        article.replaceChildren();
        const meta = document.createElement("small");
        const author = document.createElement("b");
        author.textContent = row.byline;
        article.setAttribute("lang", language);
        const label = document.createElement("span");
        label.append(author, row.time);
        meta.append(label, actionsMenu(article, row.id, row.author, row.markdown));
        const markdown = document.createElement("nt-markdown");
        markdown.setAttribute("text", row.preview);
        article.append(meta);
        if (row.quote) article.append(quoteCard(row.quote));
        article.append(markdown);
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
    showDiscussion(thread);
    follow = true;
    originalDraft = undefined;
    cancel.disabled = false;
    reply = newReply();
    limit = thread ? page : undefined;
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
