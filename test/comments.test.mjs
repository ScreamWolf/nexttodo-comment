import test from "node:test";
import assert from "node:assert/strict";
import { addComment, listComments } from "../src/comments.ts";
import { registerActions } from "../src/actions.ts";

const task = "0192d270-0000-7000-8000-000000000001";
const original = {
  id: task,
  title: "Example",
  folder_id: null,
  description: "Keep me",
};
function host() {
  const data = { folders: [], tasks: [{ ...original }], dependencies: [] };
  const storage = new Map(),
    badges = new Map(),
    actions = new Map();
  let id = 1;
  const sdk = {
    context: { plugin: "file/task-comments" },
    id: () => task.slice(0, -12) + String(++id).padStart(12, "0"),
    data: async () => structuredClone(data),
    storage: {
      get: async (key) => structuredClone(storage.get(key)),
      set: async (key, value) => storage.set(key, structuredClone(value)),
    },
    badges: { set: async (task, badge) => badges.set(task, badge) },
    actions: { handle: (id, fn) => actions.set(id, fn) },
    async apply(ops) {
      for (const { op, id, access, ...fields } of ops) {
        if (op === "folder.create")
          data.folders.push({
            id,
            parent_id: null,
            ...fields,
            plugin: { id: sdk.context.plugin, access },
          });
        else if (op === "task.create") data.tasks.push({ id, ...fields });
        else if (op === "task.update")
          Object.assign(
            data.tasks.find((t) => t.id === id),
            fields,
          );
        else assert.fail(op);
      }
    },
  };
  registerActions(sdk);
  return { sdk, actions, badges, data };
}

const post = {
  body: "Hello",
  role: "user",
  author: "本人",
  request_id: "first",
};
test("panel and agent share comments and a count without changing the original task", async () => {
  const { sdk, actions, badges, data } = host();
  const { id } = await addComment(sdk, task, post);
  const { comments } = await actions.get("list_comments")({ task_id: task });
  assert.equal(comments.length, 1);
  assert.ok(comments[0].created_at > 0);
  assert.deepEqual(comments[0], {
    ...post,
    id,
    created_at: comments[0].created_at,
  });
  const reply = await actions.get("add_comment")({
    task_id: task,
    body: "Hi",
    author: "Ada",
    request_id: "reply",
  });
  const result = await listComments(sdk, task);
  assert.equal(result.total, 2);
  assert.equal(result.comments[1].id, reply.id);
  assert.equal(result.comments[1].author, "Ada");
  assert.equal(result.comments[1].role, "agent");
  assert.equal(badges.get(task).text, "2");
  assert.deepEqual(data.tasks[0], original);
  assert.deepEqual(data.dependencies, []);
  assert.equal(data.folders[0].plugin.access, "hidden");
});

test("missing tasks, hidden volumes and misdirected indexes are rejected", async () => {
  const { sdk, data } = host();
  await addComment(sdk, task, post);
  const other = sdk.id();
  for (const id of [other, data.tasks[1].id]) {
    await assert.rejects(listComments(sdk, id));
    await assert.rejects(addComment(sdk, id, post));
  }
  data.tasks.push({ ...original, id: other });
  await sdk.storage.set(other, await sdk.storage.get(task));
  await assert.rejects(listComments(sdk, other));
  await sdk.storage.set(other, [task]);
  await assert.rejects(addComment(sdk, other, post));
  assert.deepEqual(data.tasks[0], original);
});

test("retrying the same request after a lost reply leaves only one comment", async () => {
  const { sdk } = host();
  const result = await addComment(sdk, task, post);
  assert.deepEqual(await addComment(sdk, task, post), result);
  await assert.rejects(addComment(sdk, task, { ...post, body: "changed" }));
  await assert.rejects(
    addComment(sdk, task, { ...post, body: " ", request_id: "blank" }),
  );
  assert.equal((await listComments(sdk, task)).total, 1);
});
