import assert from "node:assert/strict";
import test from "node:test";
import { commentView, followLatest } from "../src/panel.ts";

test("late Markdown layout keeps the latest comment visible until the reader scrolls up", () => {
  assert.equal(followLatest(true, 213, 213, 690), true);
  assert.equal(followLatest(true, 903, 650, 253), false);
  assert.equal(followLatest(false, 650, 650, 280), false);
  assert.equal(followLatest(false, 650, 800, 130), false);
  assert.equal(followLatest(false, 800, 930, 0), true);
});

const body =
  "\u0060\u0060\u0060js\nconst text = 42\n\u0060\u0060\u0060\nhttps://example.org/" +
  "x".repeat(500) +
  "\n<b>raw</b>";
const comments = Array.from({ length: 75 }, (_, i) => ({
  id: String(i),
  created_at: i,
  role: "user",
  author: "本人",
  body,
}));
comments[74] = {
  ...comments[74],
  role: "agent",
  author: "Alice",
  edited_at: 100,
};

test("recent comments and the full thread use the same order and Markdown source", () => {
  const recent = commentView(comments, "en");
  assert.deepEqual(recent.rows.map((row) => row.id), ["74"]);
  assert.equal(recent.older, 74);
  assert.equal(recent.rows[0].byline, "Agent · Alice");
  assert.match(recent.rows[0].time, /edited/);
  assert.equal(recent.rows[0].markdown, body);
  assert.deepEqual(commentView([], "zh").rows, []);
  const today = { ...comments[0], created_at: Date.now() };
  assert.equal(commentView([today], "zh").rows[0].time,
    new Intl.DateTimeFormat("zh", {timeStyle: "short"}).format(today.created_at));
  const all = commentView(comments, "zh", 90);
  assert.equal(all.older, 0);
  assert.equal(all.rows[0].byline, "本人");
  assert.match(all.rows.at(-1).time, /已编辑/);
  assert.deepEqual(
    all.rows.map((row) => row.id),
    comments.map((c) => c.id),
  );
  for (const limit of [30, 60])
    assert.deepEqual(
      commentView(comments, "zh", limit).rows,
      all.rows.slice(-limit),
    );
});

import { composer, editor } from "../src/panel.ts";
test("a failed reply retains its text and request id in the original task only", async () => {
  const requests = [];
  const a = composer(
    "task A",
    async (task, input) => {
      requests.push({ task, ...input });
      if (requests.length === 1) throw Error("too long");
    },
    () => crypto.randomUUID(),
  );
  a.write(body);
  await assert.rejects(a.post(), /too long/);
  assert.equal(a.text, body);
  const b = composer("task B", assert.fail, assert.fail);
  assert.equal(b.text, "");
  await a.post();
  assert.equal(a.text, "");
  assert.equal(requests.length, 2);
  assert.equal(requests[0].task, "task A");
  assert.equal(requests[0].body, body);
  assert.ok(requests[0].request_id);
  assert.deepEqual(requests[1], requests[0]);
});

test("panel deletion is cancelled before sending and edits keep their own draft", async () => {
  const { confirmDelete } = await import("../src/panel.ts");
  await confirmDelete(async () => false, assert.fail);
  let removed = false;
  await confirmDelete(
    async () => true,
    async () => {
      removed = true;
    },
  );
  assert.equal(removed, true);
  const sent = [];
  const edit = editor(
    "task A",
    "first",
    body,
    async (task, input) => {
      sent.push([task, input]);
      if (sent.length === 1) throw Error("offline");
    },
    () => crypto.randomUUID(),
  );
  assert.equal(edit.text, body);
  edit.write("corrected");
  await assert.rejects(edit.post());
  assert.equal(edit.text, "corrected");
  await edit.post();
  assert.deepEqual(sent[0], sent[1]);
  assert.equal(sent[0][1].comment_id, "first");
  assert.equal(sent[0][1].body, "corrected");
});

test("the panel explains skipped volumes even with no readable comments", () => {
  const warning =
    "Skipped 1 incompatible comment volume(s). Original data preserved.";
  assert.match(commentView([], "zh", 3, warning).warning, /跳过.*不兼容.*保留/);
  assert.equal(commentView([], "en", 3, warning).warning, warning);
  assert.equal(commentView([], "zh", 3).warning, "");
});

test("quote reply prepends an editable multiline snapshot and keeps the draft", async () => {
  const sent = [];
  const draft = composer("task", async (_, input) => sent.push(input.body), () => "id");
  draft.write("我的回复");
  draft.quote("Codex", "第一行\r\n\r\n**第二段**");
  assert.equal(draft.text, "> **Codex**：第一行\n>\n> **第二段**\n\n我的回复");
  draft.write(draft.text.replace("第一行", "摘录"));
  await draft.post();
  assert.deepEqual(sent, ["> **Codex**：摘录\n>\n> **第二段**\n\n我的回复"]);
});

test("preview and subsequent quotes prioritize the reply, editing keeps all Markdown", () => {
  const source = "> **本人**：第一段\n>\n> 第二段\n\n**收到**";
  const comment = { ...comments[74], body: source };
  const [row] = commentView([comment], "zh").rows;
  assert.equal(row.preview, "**收到**");
  assert.equal(row.markdown, source);
  const draft = composer("task", async () => {}, () => "id");
  draft.quote(comment.author, source);
  assert.equal(draft.text, "> **Alice**：**收到**\n\n");
  for (const body of ["> 单独的引用", "正文\n\n> 后面的引用", "> 引用\n仍属引用"]) {
    assert.equal(commentView([{ ...comment, body }], "zh").rows[0].preview, body);
  }
});

test("quote author cannot start a new paragraph or change Markdown emphasis", () => {
  const draft = composer("task", async () => {}, () => "id");
  draft.quote("A*\n\nB", "line", "en");
  assert.equal(draft.text, "> **A\\* B**: line\n\n");
});

test("panel and dialog separate the quote from the reply without modifying the source", () => {
  const body = "> **Codex**：**预览结束** · 短回复。\r\n>\r\n> 下一段\r\n\r\n测试**引用回复**";
  for (const limit of [1, 30]) {
    const [row] = commentView([{ ...comments[0], body }], "zh", limit).rows;
    assert.equal(row.quote, "**Codex**：**预览结束** · 短回复。\n\n下一段");
    assert.equal(row.preview, "测试**引用回复**");
    assert.equal(row.markdown, body);
  }
  const [standalone] = commentView([{ ...comments[0], body: "> 单独引用" }], "zh").rows;
  assert.equal(standalone.quote, "");
  assert.equal(standalone.preview, "> 单独引用");
});

test("a quote keeps the selected tasks, failed writes keep the draft, editing can clear references", async () => {
  const ref = crypto.randomUUID(), sent = [];
  const draft = composer("task", async (_, input) => {
    sent.push(input);
    if (sent.length === 1) throw Error("busy");
  }, () => crypto.randomUUID());
  draft.attach(ref);
  draft.attach(ref);
  draft.quote("Ada", "Review");
  await assert.rejects(draft.post());
  assert.deepEqual(draft.references, [ref]);
  await draft.post();
  assert.deepEqual(sent[0], sent[1]);
  assert.deepEqual(sent[1].references, [ref]);
  assert.deepEqual(draft.references, []);
  const edit = editor("task", "id", "Text", async (_, input) => sent.push(input), () => "edit", [ref]);
  edit.detach(ref);
  await edit.post();
  assert.deepEqual(sent[2].references, []);
});

test("list commands apply to selected lines, toggle off and preserve indentation", async () => {
  const { formatLines } = await import("../src/format.ts");
  const text = "Intro\n  A\n  B\nC";
  const run = (cmd, source = text) => formatLines(source, 6, source.lastIndexOf("C"), cmd).text;
  assert.equal(run("number"), "Intro\n  1. A\n  2. B\nC");
  assert.equal(run("bullet", run("number")), "Intro\n  - A\n  - B\nC");
  assert.equal(run("check", run("bullet")), "Intro\n  - [ ] A\n  - [ ] B\nC");
  assert.equal(run("check", run("check")), text);
  assert.equal(run("outdent", run("indent")), text);
  assert.deepEqual(formatLines("abc", 1, 1, "bullet"), { text: "- abc", start: 3, end: 3 });
});

test("undo follows draft order across task picks, text changes and reference removal", async () => {
  const { draftHistory } = await import("../src/format.ts");
  const history = draftHistory();
  const empty = { text: "", start: 0, end: 0, references: [] };
  const picked = { ...empty, references: ["A"] };
  const typed = { ...picked, text: "Review", start: 6, end: 6 };
  const both = { ...typed, references: ["A", "B"] };
  history.remember(empty);
  assert.ok(history.canUndo);
  history.remember(picked);
  history.remember(typed);
  history.remember(both);
  assert.deepEqual(history.undo(), both);
  assert.deepEqual(history.undo(), typed);
  assert.deepEqual(history.undo(), picked);
  assert.deepEqual(history.undo(), empty);
  assert.equal(history.canUndo, false);
  history.remember(typed);
  history.clear();
  assert.equal(history.undo(), undefined);
});
