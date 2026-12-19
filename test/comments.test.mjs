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
  const local = new Map();
  const sdk = {
    device: {
      storage: {
        get: async (key) => structuredClone(local.get(key)),
        set: async (key, value) => local.set(key, structuredClone(value)),
        remove: async (key) => local.delete(key),
        keys: async () => [...local.keys()],
      },
    },
    context: { plugin: "file/task-comments" },
    id: () => task.slice(0, -12) + String(++id).padStart(12, "0"),
    data: async () => structuredClone(data),
    storage: {
      keys: async () => [...storage.keys()],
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
  assert.equal(badges.get(task).text, "💬 2");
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

test("long conversations roll over by encoded code points and sort equal times by ID", async (t) => {
  t.mock.method(Date, "now", () => 1730000000000);
  const { sdk, data } = host();
  const body = '中😀"\n'.repeat(1500);
  const first = await addComment(sdk, task, { ...post, body });
  const second = await addComment(sdk, task, {
    ...post,
    body,
    request_id: "two",
  });
  const ids = await sdk.storage.get(task);
  assert.equal(ids.length, 2);
  assert.ok(!data.tasks[1].description.includes(task));
  await sdk.storage.set(task, ids.reverse());
  assert.deepEqual(
    (await listComments(sdk, task)).comments.map((c) => c.id),
    [first.id, second.id],
  );
});

test("the 20,000 point limit includes metadata and preserves the original body", async () => {
  const { sdk, data } = host();
  await addComment(sdk, task, post);
  const overhead =
    Array.from(data.tasks[1].description).length - post.body.length;
  const body = "😀".repeat(20000 - overhead);
  await addComment(sdk, task, { ...post, request_id: "limit", body });
  await assert.rejects(
    addComment(sdk, task, { ...post, request_id: "extra", body: body + "中" }),
  );
  assert.equal((await listComments(sdk, task)).comments[1].body, body);
});

test("read-only action pages fit the complete UTF-8 budget and concatenate in order", async () => {
  const { sdk, actions } = host();
  for (const request_id of ["a", "b", "c", "d"]) {
    await addComment(sdk, task, {
      ...post,
      request_id,
      body: "😀".repeat(14000),
    });
  }
  sdk.apply = sdk.storage.set = sdk.badges.set = () => assert.fail("read-only");
  const list = actions.get("list_comments");
  const all = [];
  let cursor;
  do {
    const page = await list({ task_id: task, cursor });
    assert.ok(Buffer.byteLength(JSON.stringify(page)) < 100000);
    assert.equal(page.total, 4);
    all.push(...page.comments);
    cursor = page.next_cursor;
  } while (cursor);
  assert.deepEqual(all, (await listComments(sdk, task)).comments);
  await assert.rejects(list({ task_id: task, cursor: "unknown" }));
});

test("a staged request needs an explicit identical retry if apply never happened", async () => {
  const { sdk } = host();
  const apply = sdk.apply;
  sdk.apply = async () => {
    throw new Error("interrupted");
  };
  await assert.rejects(addComment(sdk, task, post), /interrupted/);
  sdk.apply = apply;
  await assert.rejects(
    addComment(sdk, task, { ...post, body: "different" }),
    /conflict/,
  );
  assert.equal((await listComments(sdk, task)).total, 0);
  const reply = await addComment(sdk, task, post);
  assert.deepEqual(await addComment(sdk, task, post), reply);
  assert.equal((await listComments(sdk, task)).total, 1);
});

for (const phase of ["create", "index", "reply"]) {
  test("recover exactly once after " + phase, async () => {
    const { sdk, data, badges } = host();
    const [obj, method] =
      phase === "create"
        ? [sdk, "apply"]
        : phase === "index"
          ? [sdk.storage, "set"]
          : [sdk.badges, "set"];
    const original = obj[method];
    obj[method] = async (...args) => {
      await original(...args);
      throw new Error("interrupted");
    };
    await assert.rejects(addComment(sdk, task, post), /interrupted/);
    obj[method] = original;
    if (phase === "create") {
      const { recoverPending } = await import("../src/comments.ts");
      await recoverPending(sdk);
      assert.equal((await listComments(sdk, task)).total, 1);
    }
    const { id } = await addComment(sdk, task, post);
    assert.deepEqual(
      (await listComments(sdk, task)).comments.map((c) => c.id),
      [id],
    );
    assert.equal(data.tasks.length, 2);
    assert.equal(badges.get(task).text, "💬 1");
    assert.deepEqual(await sdk.device.storage.keys(), []);
  });
}

test("an unavailable journal or corrupt data stops writes without replacing records", async () => {
  const { sdk, data } = host();
  const set = sdk.device.storage.set;
  sdk.device.storage.set = async () => {
    throw new Error("full");
  };
  await assert.rejects(addComment(sdk, task, post), /full/);
  assert.deepEqual(data.tasks, [original]);
  sdk.device.storage.set = set;
  await addComment(sdk, task, post);
  const volume = data.tasks[1];
  volume.description = '{"version":1,"comments":[null]}';
  await assert.rejects(addComment(sdk, task, post));
  assert.equal(volume.description, '{"version":1,"comments":[null]}');
  data.tasks.pop();
  await assert.rejects(addComment(sdk, task, post));
  assert.deepEqual(data.tasks, [original]);
});

test("an unindexed volume with changed contents cannot be silently adopted or replayed", async () => {
  const { sdk, data } = host();
  const set = sdk.storage.set;
  sdk.storage.set = async () => {
    throw new Error("full");
  };
  await assert.rejects(addComment(sdk, task, post), /full/);
  sdk.storage.set = set;
  const volume = data.tasks[1];
  volume.description = volume.description.replace("Hello", "Unexpected");
  await assert.rejects(addComment(sdk, task, post), /conflict/);
  assert.equal(data.tasks.length, 2);
  assert.equal(await sdk.storage.get(task), undefined);
});

test("missing volume after confirmed creation prevents replay", async () => {
  const { sdk, data } = host();
  const set = sdk.storage.set;
  sdk.storage.set = async () => {
    throw new Error("full");
  };
  await assert.rejects(addComment(sdk, task, post), /full/);
  sdk.storage.set = set;
  data.tasks.pop();
  await assert.rejects(addComment(sdk, task, post));
  assert.deepEqual(data.tasks, [original]);
});

test("overlapping retries handled by one background return the same ID", async () => {
  const { actions, data } = host();
  const add = actions.get("add_comment");
  const args = { ...post, task_id: task };
  const [first, retry] = await Promise.all([add(args), add(args)]);
  assert.deepEqual(first, retry);
  assert.equal(data.tasks.length, 2);
});

test("startup repairs only missing and stale counts after a failed write, without posting again", async () => {
  const { sdk, badges, data } = host();
  const second = sdk.id();
  data.tasks.push({ ...original, id: second });
  await addComment(sdk, task, post);
  await addComment(sdk, second, post);
  sdk.badges.set = async () => {
    throw new Error("offline");
  };
  await assert.rejects(
    addComment(sdk, task, { ...post, request_id: "next" }),
    /offline/,
  );
  badges.set(task, { text: "2", color: "neutral" }); // Legacy badge, correct count.
  badges.delete(second);
  const writes = [];
  sdk.badges.list = async () =>
    Array.from(badges, ([task, badge]) => ({ task, badge }));
  sdk.badges.set = async (batch) => {
    writes.push(batch);
    for (const [id, badge] of Object.entries(batch)) badges.set(id, badge);
  };
  sdk.apply = sdk.storage.set = () => assert.fail("unexpected data write");
  const { reconcileCounts } = await import("../src/recovery.ts");
  await reconcileCounts(sdk);
  await reconcileCounts(sdk);
  assert.deepEqual(writes, [
    {
      [task]: { text: "💬 2", color: "neutral" },
      [second]: { text: "💬 1", color: "neutral" },
    },
  ]);
});

test("reconciliation follows the visible UUID, leaves incomplete threads alone and clears valid zeroes", async () => {
  const { sdk, badges, data, actions } = host();
  await addComment(sdk, task, post);
  const [source, volume] = data.tasks;
  const replacement = sdk.id();
  data.tasks.splice(0, 1, { ...source, id: replacement });
  badges.delete(task);
  badges.set(replacement, { text: "1", color: "neutral" });
  sdk.badges.list = async () =>
    Array.from(badges, ([task, badge]) => ({ task, badge }));
  sdk.badges.set = async (batch) => {
    for (const [id, badge] of Object.entries(batch))
      if (badge) badges.set(id, badge);
      else badges.delete(id);
  };
  const { reconcileCounts } = await import("../src/recovery.ts");
  await reconcileCounts(sdk);
  assert.equal(badges.size, 0);
  const read = () => actions.get("list_comments")({ task_id: task });
  await assert.rejects(read, /unavailable/);
  assert.equal((await listComments(sdk, replacement)).total, 0);
  data.tasks.push({ ...source, folder_id: sdk.id() });
  await reconcileCounts(sdk);
  await assert.rejects(read, /unavailable/);
  assert.equal(badges.size, 0);
  data.tasks.pop();
  data.tasks.push(source);
  await reconcileCounts(sdk);
  assert.equal(badges.get(task).text, "💬 1");
  assert.equal((await read()).comments[0].body, post.body);
  data.tasks.splice(1, 1);
  await assert.rejects(read, /unavailable/);
  await assert.rejects(reconcileCounts(sdk), /unavailable/);
  assert.equal(badges.get(task).text, "💬 1");
  data.tasks.push({ ...volume, description: '{"version":1,"comments":[]}' });
  await reconcileCounts(sdk);
  assert.equal(badges.size, 0);
});

test("background defers restore updates during read-only actions", async () => {
  const { sdk, badges, actions } = host();
  const events = new Map();
  sdk.on = (name, listener) => events.set(name, listener);
  await addComment(sdk, task, post);
  badges.delete(task);
  let reading = false;
  sdk.badges.list = async () => [];
  sdk.badges.set = async (batch) => {
    assert.equal(reading, false);
    badges.set(task, batch[task]);
  };
  const { startBackground } = await import("../src/recovery.ts");
  await startBackground(sdk);
  assert.equal(badges.get(task).text, "💬 1");
  badges.delete(task);
  await events.get("changed")({ tasks: [sdk.id()], folders: [] });
  assert.equal(badges.size, 0);
  const wait = Promise.withResolvers();
  const data = sdk.data;
  sdk.data = () => wait.promise;
  reading = true;
  const list = actions.get("list_comments")({ task_id: task });
  const refreshed = events.get("changed")({ tasks: [task], folders: [] });
  wait.resolve(await data());
  await list;
  assert.equal(badges.size, 0);
  reading = false;
  await refreshed;
  assert.equal(badges.get(task).text, "💬 1");
});

test("editing a panel reply from CLI preserves identity and retries exactly once", async () => {
  const { sdk, actions } = host();
  const { id } = await addComment(sdk, task, post);
  const [before] = (await listComments(sdk, task)).comments;
  const edit = actions.get("edit_comment");
  const args = {
    task_id: task,
    comment_id: id,
    request_id: "edit",
    body: "Corrected",
  };
  assert.deepEqual(await edit(args), { id });
  const [after] = (await listComments(sdk, task)).comments;
  assert.ok(after.edited_at >= before.created_at);
  for (const key of ["author", "role", "id", "created_at", "request_id"])
    assert.equal(after[key], before[key]);
  assert.equal(after.body, args.body);
  await edit(args);
  await assert.rejects(edit({ ...args, body: "Different" }));
  await assert.rejects(
    edit({ ...args, request_id: "big", body: "中".repeat(20000) }),
  );
  assert.deepEqual((await listComments(sdk, task)).comments, [after]);
});

test("retrying an edit after a failed rollover index commit restores exactly one copy", async () => {
  const { sdk, actions } = host();
  const { id } = await addComment(sdk, task, post);
  const other = await addComment(sdk, task, {
    ...post,
    body: "x".repeat(10000),
    request_id: "other",
  });
  const edit = actions.get("edit_comment");
  const args = {
    task_id: task,
    comment_id: id,
    request_id: "move",
    body: "😀".repeat(9000),
  };
  const save = sdk.storage.set;
  sdk.storage.set = async () => {
    throw Error("interrupted");
  };
  await assert.rejects(edit(args), /interrupted/);
  await assert.rejects(listComments(sdk, task), /Pending/);
  const { exportComments } = await import("../src/export.ts");
  sdk.context.task = task;
  await assert.rejects(exportComments(sdk, task, "json"), /Pending/);
  sdk.storage.set = save;
  await edit(args);
  await edit(args);
  const { comments } = await listComments(sdk, task);
  assert.deepEqual(
    comments.map((c) => c.id),
    [id, other.id],
  );
  assert.equal(comments[0].body, args.body);
  assert.equal(comments[1].body, "x".repeat(10000));
});

test("mutations are task scoped and deleting twice clears only the target badge", async () => {
  const { sdk, actions, badges, data } = host();
  const { id } = await addComment(sdk, task, post);
  const other = sdk.id();
  data.tasks.push({ ...original, id: other });
  await addComment(sdk, other, post);
  const args = { task_id: other, comment_id: id, request_id: "remove" };
  await assert.rejects(actions.get("edit_comment")({ ...args, body: "wrong" }));
  const remove = actions.get("delete_comment");
  await remove(args);
  assert.equal((await listComments(sdk, task)).total, 1);
  await remove({ ...args, task_id: task });
  await remove({ ...args, task_id: task });
  assert.equal((await listComments(sdk, task)).total, 0);
  assert.equal((await listComments(sdk, other)).total, 1);
  assert.equal(badges.get(task), null);
  assert.equal(badges.get(other).text, "💬 1");
});

test("unsupported volumes are skipped read-only and preserved throughout new CRUD", async () => {
  const { sdk, actions, data, badges } = host();
  await addComment(sdk, task, post);
  const old = data.tasks[1];
  old.description = old.description.replace('"version":1', '"version":2');
  const before = structuredClone(data);
  const list = () => actions.get("list_comments")({ task_id: task });
  const { total, warning } = await list();
  assert.equal(total, 0);
  assert.match(warning, /Skipped 1 incompatible/);
  assert.deepEqual(data, before);
  assert.equal(badges.get(task).text, "💬 1");
  const added = await actions.get("add_comment")({
    task_id: task,
    request_id: "second",
    body: "New",
    author: "Ada",
  });
  assert.equal(added.warning, warning);
  assert.deepEqual(await sdk.storage.get(task), [old.id, data.tasks[2].id]);
  assert.equal(badges.get(task).text, "💬 1");
  const target = { task_id: task, comment_id: added.id };
  const edit = await actions.get("edit_comment")({
    ...target,
    request_id: "edit",
    body: "Edited",
  });
  assert.equal(edit.warning, warning);
  assert.deepEqual(
    (await list()).comments.map((c) => c.body),
    ["Edited"],
  );
  const deleted = await actions.get("delete_comment")({
    ...target,
    request_id: "delete",
  });
  assert.equal(deleted.warning, warning);
  assert.equal((await list()).total, 0);
  assert.deepEqual(data.tasks.slice(0, 2), before.tasks);
});

test("embedded task IDs in early volumes cannot cross task boundaries", async () => {
  const { sdk, data } = host();
  await addComment(sdk, task, post);
  const volume = data.tasks[1];
  const record = JSON.parse(volume.description);
  volume.description = JSON.stringify({ ...record, task_id: task });
  assert.equal((await listComments(sdk, task)).total, 1);
  volume.description = JSON.stringify({ ...record, task_id: sdk.id() });
  await assert.rejects(listComments(sdk, task));
  await assert.rejects(addComment(sdk, task, post));
});

test("daily multi-volume discussion stays within the SDK write budget", async (t) => {
  const { sdk, actions, data } = host();
  const batches = t.mock.method(sdk, "apply");
  const indexes = t.mock.method(sdk.storage, "set");
  const badges = t.mock.method(sdk.badges, "set");
  const start = performance.now();
  const ids = [];
  for (let i = 0; i < 12; i++) {
    const { id } = await actions.get("add_comment")({
      task_id: task,
      author: "Tester",
      body: i + "进度报告".repeat(750),
      request_id: "p" + i,
    });
    ids.push(id);
  }
  const posted = performance.now();
  const list = actions.get("list_comments");
  const first = await list({ task_id: task });
  const loaded = performance.now();
  const next = await list({ task_id: task, cursor: first.next_cursor });
  const paged = performance.now();
  assert.equal(first.total, 12);
  assert.ok(first.next_cursor);
  assert.equal(next.next_cursor, null);
  assert.deepEqual(
    [...first.comments, ...next.comments].map((c) => c.id),
    ids,
  );
  assert.deepEqual(data.tasks[0], original);
  assert.equal((await sdk.storage.get(task)).length, 3);
  assert.equal(batches.mock.callCount(), 12);
  assert.equal(indexes.mock.callCount(), 3);
  assert.equal(badges.mock.callCount(), 12);
  t.diagnostic(
    `SDK fixture (ms): mean post ${((posted - start) / 12).toFixed(2)}, ` +
      `first page ${(loaded - posted).toFixed(2)}, next page ${(paged - loaded).toFixed(2)}`,
  );
});

test("independent plugin pages cannot acknowledge lost appends", async () => {
  const other = await import("../src/comments.ts?other");
  const { sdk } = host();
  await addComment(sdk, task, post);
  const results = await Promise.allSettled(
    [addComment, other.addComment].map((add, i) =>
      add(sdk, task, { ...post, request_id: String(i) }),
    ),
  );
  const listed = await listComments(sdk, task);
  for (const result of results) {
    if (result.status === "fulfilled")
      assert.ok(listed.comments.some((c) => c.id === result.value.id));
    else assert.match(result.reason.message, /busy/);
  }
  assert.deepEqual(await sdk.device.storage.keys(), []);
});

test("late edit retries cannot revert newer text or reuse request IDs", async () => {
  const { sdk, actions } = host();
  const { id } = await addComment(sdk, task, post);
  const edit = actions.get("edit_comment");
  const a = { task_id: task, comment_id: id, request_id: "a", body: "one" };
  await edit(a);
  await edit({ ...a, request_id: "b", body: "two" });
  await edit(a);
  assert.equal((await listComments(sdk, task)).comments[0].body, "two");
  assert.equal(
    "previous_edits" in (await listComments(sdk, task)).comments[0],
    false,
  );
  await assert.rejects(edit({ ...a, body: "changed" }), /conflict/);
  await assert.rejects(
    addComment(sdk, task, { ...post, request_id: "a" }),
    /conflict/,
  );
});

test("delete retries cannot target another comment or collide with adds and edits", async () => {
  const { sdk, actions } = host();
  const { id } = await addComment(sdk, task, post);
  const second = await addComment(sdk, task, { ...post, request_id: "second" });
  const remove = actions.get("delete_comment");
  const args = { task_id: task, comment_id: id, request_id: "delete" };
  await actions.get("edit_comment")({
    ...args,
    request_id: "edit",
    body: "changed",
  });
  for (const request_id of ["first", "edit"])
    await assert.rejects(remove({ ...args, request_id }), /conflict/);
  await remove(args);
  await remove(args);
  await assert.rejects(remove({ ...args, comment_id: second.id }), /conflict/);
  await assert.rejects(
    addComment(sdk, task, { ...post, request_id: "delete" }),
    /conflict/,
  );
  await assert.rejects(
    actions.get("edit_comment")({
      ...args,
      comment_id: second.id,
      body: "changed",
    }),
    /conflict/,
  );
});

test("a fresh panel request can replace an unapplied draft without replaying it", async () => {
  const { sdk } = host();
  const apply = sdk.apply;
  sdk.apply = async () => {
    throw Error("failed");
  };
  await assert.rejects(addComment(sdk, task, post), /failed/);
  sdk.apply = apply;
  await addComment(sdk, task, { ...post, body: "new text", request_id: "new" });
  assert.deepEqual(
    (await listComments(sdk, task)).comments.map((c) => c.body),
    ["new text"],
  );
});

test("a storage quota failure after saving the write claim releases the device", async () => {
  const { sdk } = host();
  const storage = sdk.device.storage;
  const set = storage.set;
  storage.set = async (...args) => {
    await set(...args);
    throw Error("quota");
  };
  await assert.rejects(addComment(sdk, task, post), /quota/);
  assert.deepEqual(await storage.keys(), []);
  storage.set = set;
  await addComment(sdk, task, post);
});

test("a stranded claim stops recovery and writes until it expires", async (t) => {
  const { sdk } = host();
  const { recoverPending } = await import("../src/comments.ts");
  const storage = sdk.device.storage;
  const remove = storage.remove;
  storage.remove = async () => {
    throw Error("disconnected");
  };
  await assert.rejects(recoverPending(sdk), /disconnected/);
  storage.remove = remove;
  await assert.rejects(addComment(sdk, task, post), /busy/);
  await assert.rejects(recoverPending(sdk), /busy/);
  const later = Date.now() + 121000;
  t.mock.method(Date, "now", () => later);
  await addComment(sdk, task, post);
  assert.deepEqual(await storage.keys(), []);
});

test("comment badges show the exact count through 99 and 99+ from 100", async () => {
  const { countBadge } = await import("../src/badges.ts");
  assert.equal(countBadge(0), null);
  assert.equal(countBadge(7).text, "💬 7");
  assert.equal(countBadge(99).text, "💬 99");
  assert.equal(countBadge(100).text, "💬 99+");
  assert.equal(countBadge(1_000_000).text, "💬 99+");
});

test("agent task references round-trip, survive text edits, and participate in retries", async () => {
  const { sdk, actions, data } = host();
  const refs = [crypto.randomUUID(), crypto.randomUUID()];
  const add = actions.get("add_comment"), edit = actions.get("edit_comment");
  const input = { task_id: task, author: "Reviewer", body: "Related", references: refs, request_id: "refs" };
  const { id } = await add(input);
  const read = async () => (await listComments(sdk, task)).comments[0].references;
  assert.deepEqual(await read(), refs);
  await assert.rejects(add({ ...input, references: [] }), /conflict/);
  await assert.rejects(add({ ...input, request_id: "bad", references: ["#42"] }), /reference/i);
  const update = { task_id: task, comment_id: id, request_id: "keep", body: "Updated" };
  await edit(update);
  assert.deepEqual(await read(), refs);
  const clear = { ...update, request_id: "clear", references: [] };
  await edit(clear);
  assert.deepEqual(await read() ?? [], []);
  await assert.rejects(edit({ ...clear, references: refs }), /conflict/);
  assert.deepEqual(data.dependencies, []);
});
