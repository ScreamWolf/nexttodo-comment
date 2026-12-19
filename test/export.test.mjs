import test from "node:test";
import assert from "node:assert/strict";
import { exportComments } from "../src/export.ts";

const task = "0192d270-0000-7000-8000-000000000001";
const thread = Array.from({ length: 32 }, (_, i) => ({
  id: "comment-" + String(i).padStart(2, "0"),
  role: "agent",
  author: "小明 🌍",
  created_at: 1700000000000 + i,
  ...(i === 0 ? { edited_at: 1700000001000 } : {}),
  body: "第" + i + "条\n\n```js\nconst x = '🎈';\n```\n\n" + "长".repeat(4000),
}));

function host(comments) {
  const context = { plugin: "file/task-comments", task };
  const data = {
    tasks: [{ id: task, description: "Keep me" }],
    folders: [
      { id: "folder", plugin: { id: context.plugin, access: "hidden" } },
    ],
  };
  const index = [];
  for (const comment of comments.toReversed()) {
    const id = "volume-" + comment.id;
    index.push(id);
    data.tasks.push({
      id,
      folder_id: "folder",
      description: JSON.stringify({
        version: 1,
        comments: [{ ...comment, request_id: "request-" + comment.id }],
      }),
    });
  }
  const saved = [];
  const sdk = {
    context,
    device: { storage: { get: async () => undefined } },
    data: async () => data,
    storage: { get: async () => index, keys: async () => [task] },
    files: {
      save: async (blob, name) => {
        saved.push({ blob, name });
      },
    },
  };
  return { sdk, saved, data };
}

test("JSON saves all pages in chronological order without internal request IDs", async () => {
  const { sdk, saved } = host(thread);
  await exportComments(sdk, task, "json");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].name, "comments-" + task + ".json");
  assert.deepEqual(JSON.parse(await saved[0].blob.text()), {
    task_id: task,
    comments: thread,
  });
});

test("Markdown retains ordered metadata, Unicode and complete fenced code", async () => {
  const { sdk, saved } = host(thread);
  await exportComments(sdk, task, "md");
  assert.equal(saved[0].name, "comments-" + task + ".md");
  const text = await saved[0].blob.text();
  assert.ok(text.startsWith("# " + task + "\n"));
  assert.ok(text.includes("2023-11-14T22:13:21.000Z"));
  let offset = 0;
  for (const comment of thread) {
    const id = text.indexOf(comment.id, offset);
    const body = text.indexOf(comment.body, id);
    assert.ok(id >= offset && body > id);
    const meta = text.slice(id, body);
    assert.ok(meta.includes(comment.author));
    assert.ok(meta.includes(new Date(comment.created_at).toISOString()));
    offset = body + comment.body.length;
  }
});

test("changing the active task during load stops export before saving", async () => {
  const { sdk, saved } = host(thread);
  const pending = exportComments(sdk, task, "json");
  sdk.context.task = "other";
  await pending;
  assert.equal(saved.length, 0);
});

test("empty exports retain the task identity", async () => {
  const { sdk, saved } = host([]);
  await exportComments(sdk, task, "json");
  await exportComments(sdk, task, "md");
  assert.deepEqual(JSON.parse(await saved[0].blob.text()), {
    task_id: task,
    comments: [],
  });
  assert.equal(await saved[1].blob.text(), "# " + task + "\n");
});

test("a missing volume prevents both saves", async () => {
  const { sdk, saved, data } = host(thread);
  data.tasks.pop();
  for (const format of ["json", "md"])
    await assert.rejects(
      exportComments(sdk, task, format),
      /volume unavailable/,
    );
  assert.equal(saved.length, 0);
});

test("dismissing the picker or failing to save leaves the task and comments untouched", async () => {
  const { sdk, data } = host(thread);
  const before = structuredClone(data);
  sdk.files.save = async () => {};
  await exportComments(sdk, task, "json");
  sdk.files.save = async () => {
    throw new Error("disk full");
  };
  await assert.rejects(exportComments(sdk, task, "md"), /disk full/);
  assert.deepEqual(data, before);
});

test("exports disclose skipped formats and include only readable comments", async () => {
  const { sdk, saved, data } = host(thread.slice(0, 2));
  data.tasks[1].description = '{"version":0,"items":["private"]}';
  await exportComments(sdk, task, "json");
  await exportComments(sdk, task, "md");
  const json = JSON.parse(await saved[0].blob.text());
  assert.match(json.warning, /Skipped 1 incompatible/);
  assert.deepEqual(json.comments, [thread[0]]);
  const md = await saved[1].blob.text();
  assert.ok(md.includes(json.warning));
  assert.ok(md.includes(thread[0].body));
  assert.ok(!md.includes("private"));
});

test("both exports retain task references separately from the comment text", async () => {
  const ref = crypto.randomUUID();
  const { sdk, saved } = host([{ ...thread[0], references: [ref] }]);
  await exportComments(sdk, task, "json");
  await exportComments(sdk, task, "md");
  assert.deepEqual(JSON.parse(await saved[0].blob.text()).comments[0].references, [ref]);
  assert.ok((await saved[1].blob.text()).includes(ref));
});
