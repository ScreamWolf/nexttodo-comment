import assert from "node:assert/strict";
import test from "node:test";
import { commentView } from "../src/panel.ts";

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
  const recent = commentView(comments, "en", 3);
  assert.deepEqual(
    recent.rows.map((row) => row.id),
    ["72", "73", "74"],
  );
  assert.equal(recent.older, 72);
  assert.equal(recent.rows[0].byline, "Me");
  assert.equal(recent.rows[2].byline, "Agent · Alice");
  assert.match(recent.rows[2].time, /edited/);
  assert.equal(recent.rows[2].markdown, body);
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

import { composer } from "../src/panel.ts";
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
  const { confirmDelete, editor } = await import("../src/panel.ts");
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
