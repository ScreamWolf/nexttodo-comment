import type { Data, Json, Nt, PluginOp } from "@nexttodo/plugin";
import { setCount } from "./badges.ts";

export type Comment = {
  id: string;
  role: "user" | "agent";
  author: string;
  body: string;
  references?: string[];
  request_id: string;
  created_at: number;
  edited_at?: number;
  edit_request_id?: string;
  previous_edits?: { request: string; body: string; refs?: string }[];
};

export function validReferences(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(id => typeof id === "string" &&
    /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)) &&
    new Set(value).size === value.length;
}

export function visibleTask(data: Data, task: Data["tasks"][number]) {
  let parent = task.folder_id;
  const seen = new Set<string>();
  while (parent) {
    const ancestor = data.folders.find((f) => f.id === parent);
    if (!ancestor || seen.has(parent) || ancestor.plugin?.access === "hidden")
      return false;
    seen.add(parent);
    parent = ancestor.parent_id;
  }
  return true;
}

export function taskSnapshot(data: Data) {
  return { data, tasks: new Map(data.tasks.map((t) => [t.id, t])) };
}

export async function load(
  sdk: Nt,
  taskId: string,
  snapshot?: ReturnType<typeof taskSnapshot> & ({} | {
    indexes: Map<string, Json | undefined>;
    conflicts: Set<string>;
  }),
) {
  const { data, tasks } = snapshot ?? taskSnapshot(await sdk.data());
  const task = tasks.get(taskId);
  if (!task || !visibleTask(data, task)) throw new Error("Task unavailable");
  const folder = data.folders.find(
    (f) => f.plugin?.id === sdk.context.plugin && f.plugin.access === "hidden",
  );
  const recovery = snapshot && "indexes" in snapshot ? snapshot : undefined;
  const index =
    (recovery ? recovery.indexes.get(taskId) : await sdk.storage.get(taskId)) ??
    [];
  if (
    !Array.isArray(index) ||
    !index.every((id) => typeof id === "string") ||
    new Set(index).size !== index.length
  )
    throw new Error("Invalid comment index");
  const volumes = index.flatMap((id) => {
    const volume = tasks.get(id);
    if (!folder || !volume || volume.folder_id !== folder.id)
      throw new Error("Comment volume unavailable");
    const comments = decode(volume.description, taskId);
    return comments ? [{ id, comments }] : [];
  });
  const comments = volumes
    .flatMap((v) => v.comments)
    .sort(
      (a, b) =>
        a.created_at - b.created_at || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
  if (
    new Set(comments.map((c) => c.id)).size !== comments.length ||
    new Set(comments.map((c) => c.request_id)).size !== comments.length
  )
    throw new Error("Duplicate comment");
  if (recovery) {
    if (index.some((id) => recovery.conflicts.has(id)))
      throw new Error("Ambiguous comment volume");
  } else await checkOwnership(sdk, taskId, index);
  // Preserve the complete index for future appends and pending-write recovery.
  const skipped = index.length - volumes.length;
  const notice: { warning?: string } = skipped
    ? {
        warning: `Skipped ${skipped} incompatible comment volume(s). Original data preserved.`,
      }
    : {};
  return { comments, folder, volumes, index, tasks, notice };
}

function decode(description: string, taskId: string): Comment[] | undefined {
  const record = JSON.parse(description);
  if (record?.task_id !== undefined && record.task_id !== taskId)
    throw new Error("Comment volume belongs to another task");
  if (
    Number.isSafeInteger(record?.version) &&
    record.version >= 0 &&
    record.version !== 1
  )
    return undefined;
  if (
    record?.version !== 1 ||
    !Array.isArray(record.comments) ||
    !record.comments.every(
      (c: Comment) =>
        c &&
        (c.role === "user" || c.role === "agent") &&
        (c.references === undefined || validReferences(c.references)) &&
        Number.isSafeInteger(c.created_at) &&
        (c.edited_at === undefined || Number.isSafeInteger(c.edited_at)) &&
        (c.edit_request_id === undefined ||
          typeof c.edit_request_id === "string") &&
        (c.previous_edits === undefined ||
          (Array.isArray(c.previous_edits) &&
            c.previous_edits.every(
              (e) =>
                typeof e?.request === "string" && typeof e.body === "string",
            ))) &&
        [c.id, c.body, c.author, c.request_id].every(
          (value) => typeof value === "string" && value.trim(),
        ),
    )
  )
    throw new Error("Invalid comment volume");
  return record.comments;
}

export function encode(comments: Comment[]) {
  return JSON.stringify({ version: 1, comments });
}

export function encodeChange(comments: Comment[], changed: Comment) {
  const combined = encode(comments);
  const rollover = comments.length > 1 && Array.from(combined).length > 18000;
  const description = rollover ? encode([changed]) : combined;
  if (Array.from(description).length > 20000)
    throw Error("Comment exceeds 20,000 code points including metadata");
  return { description, rollover };
}

async function checkOwnership(sdk: Nt, taskId: string, index: string[]) {
  if (!index.length) return;
  for (const key of await sdk.storage.keys()) {
    if (key === taskId) continue;
    const other = await sdk.storage.get(key);
    if (
      Array.isArray(other) &&
      other.some((id) => typeof id === "string" && index.includes(id))
    )
      throw new Error("Ambiguous comment volume");
  }
}

export async function listComments(sdk: Nt, taskId: string, snapshot?: ReturnType<typeof taskSnapshot>) {
  const { comments, notice, tasks, index } = await load(sdk, taskId, snapshot);
  const pending = await sdk.device.storage.get(prefix + taskId);
  if (
    pending !== undefined &&
    (!pending ||
      typeof pending !== "object" ||
      Array.isArray(pending) ||
      typeof pending.volumeId !== "string" ||
      (!index.includes(pending.volumeId) &&
        (pending.applied || tasks.has(pending.volumeId))))
  )
    throw Error("Pending comment volume, retry the write");
  return {
    comments: comments.map(({ previous_edits: _, ...comment }) => comment),
    total: comments.length,
    ...notice,
  };
}

const prefix = "volume:";
export async function digest(value: string) {
  const bytes = new TextEncoder().encode(value);
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  )
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}

// Reserve a deletion before apply, so a lost response cannot redirect its retry.
export async function checkRequest(
  sdk: Nt,
  task: string,
  comments: Comment[],
  id: string,
  deleting?: string,
) {
  const key = "deletes";
  const receipts = (await sdk.device.storage.get(key)) ?? [];
  if (!Array.isArray(receipts) || !receipts.every((r) => typeof r === "string"))
    throw Error("Invalid delete receipts");
  const token = (await digest(JSON.stringify([task, id]))) + ":";
  const target = deleting ? await digest(deleting) : undefined;
  const receipt = receipts.find((r) => r.startsWith(token));
  if (receipt && (!deleting || receipt !== token + target))
    throw Error("Request ID conflict");
  const hash = await digest(id);
  const previous = comments.find(
    (c) =>
      c.request_id === id ||
      c.edit_request_id === id ||
      c.previous_edits?.some((e) => e.request === hash),
  );
  if (deleting) {
    if (previous) throw Error("Request ID conflict");
    if (!receipt)
      await sdk.device.storage.set(key, [
        ...receipts.slice(-31),
        token + target,
      ]);
  }
  return previous;
}

// The local journal contains only identifiers and hashes. Never recreate content
// at startup: only attach a known, already committed hidden volume.
type Request = { id: string; payload: string; source?: string };
export async function recoverTask(sdk: Nt, taskId: string, request?: Request) {
  const key = prefix + taskId;
  const pending = await sdk.device.storage.get(key);
  if (pending === undefined) return;
  if (
    typeof pending !== "object" ||
    Array.isArray(pending) ||
    typeof pending.volumeId !== "string" ||
    typeof pending.folderId !== "string"
  )
    throw new Error("Invalid pending volume");
  const { volumeId, folderId } = pending;
  const { folder, index, tasks, comments } = await load(sdk, taskId);
  const indexed = index.at(-1) === volumeId;
  const base = indexed ? index.slice(0, -1) : index;
  if ((await digest(JSON.stringify(base))) !== pending.index)
    throw new Error("Pending index conflict");
  await checkOwnership(sdk, taskId, [volumeId]);
  const volume = tasks.get(volumeId);
  if (!volume) {
    if (
      pending.applied !== false ||
      (pending.source && !comments.some((c) => c.id === pending.source))
    )
      throw new Error("Pending volume unavailable");
    if (!request) return;
    if (
      pending.request !== (await digest(request.payload)) &&
      (typeof pending.requestId !== "string" ||
        pending.requestId === (await digest(request.id)))
    )
      throw new Error("Pending request conflict: retry the original request");
    // Explicit fresh input supersedes only an unconfirmed, absent volume.
    await sdk.device.storage.remove(key);
    return;
  }
  if (
    folder?.id !== folderId ||
    volume.folder_id !== folderId ||
    pending.description !== (await digest(volume.description))
  )
    throw new Error("Pending volume conflict");
  const incoming = decode(volume.description, taskId);
  if (!incoming) throw new Error("Unsupported pending volume");
  if (!indexed) {
    if (
      incoming.some((c) =>
        comments.some(
          (old) => old.id === c.id || old.request_id === c.request_id,
        ),
      )
    )
      throw new Error("Pending comment conflict");
    await sdk.storage.set(taskId, [...index, volumeId]);
  }
  await setCount(
    sdk,
    taskId,
    comments.length + (indexed ? 0 : incoming.length),
  );
  await sdk.device.storage.remove(key);
}

// Serialize overlapping requests inside a single plugin page.
let writes = Promise.resolve();
export function serializeWrite<T>(work: () => Promise<T>) {
  const result = writes.then(work);
  writes = result.then(
    () => undefined,
    () => undefined,
  );
  return result;
}

// Each iframe has a separate module queue. Publish a unique claim before
// checking peers so simultaneous writers can both back off, never both win.
export function write<T>(sdk: Nt, work: () => Promise<T>) {
  return serializeWrite(async () => {
    const storage = sdk.device.storage;
    const claim = "writer:" + sdk.id();
    try {
      await storage.set(claim, Date.now() + 120000);
      for (const key of await storage.keys()) {
        if (key === claim || !key.startsWith("writer:")) continue;
        const expiry = await storage.get(key);
        if (expiry === undefined) continue;
        if (typeof expiry !== "number" || expiry > Date.now())
          throw Error("Comments busy, please retry");
        await storage.remove(key);
      }
      return await work();
    } finally {
      await storage.remove(claim);
    }
  });
}

export function recoverPending(sdk: Nt) {
  return write(sdk, () => recoverAll(sdk));
}

async function recoverAll(sdk: Nt) {
  const keys = await sdk.device.storage.keys();
  const results = await Promise.allSettled(
    keys
      .filter((key) => key.startsWith(prefix))
      .map((key) => recoverTask(sdk, key.slice(prefix.length))),
  );
  const failure = results.find((r) => r.status === "rejected");
  if (failure) throw failure.reason;
}

export function addComment(
  sdk: Nt,
  taskId: string,
  input: Pick<Comment, "body" | "references" | "role" | "author" | "request_id">,
) {
  return write(sdk, () => append(sdk, taskId, input));
}

async function append(
  sdk: Nt,
  taskId: string,
  input: Pick<Comment, "body" | "references" | "role" | "author" | "request_id">,
) {
  if (!input.body.trim() || !input.author.trim() || !input.request_id.trim())
    throw new Error("Expected nonempty text");
  const request = {
    id: input.request_id,
    payload: JSON.stringify([
      input.request_id,
      input.role,
      input.author,
      input.body,
      ...(input.references ?? []),
    ]),
  };
  await recoverTask(sdk, taskId, request);
  const { comments, folder, volumes, index, notice } = await load(sdk, taskId);
  const previous = await checkRequest(sdk, taskId, comments, input.request_id);
  if (previous) {
    if (
      previous.request_id !== input.request_id ||
      previous.role !== input.role ||
      previous.author !== input.author ||
      previous.body !== input.body ||
      JSON.stringify(previous.references ?? []) !== JSON.stringify(input.references ?? [])
    )
      throw new Error("Request ID conflict");
    await setCount(sdk, taskId, comments.length);
    return { id: previous.id, ...notice };
  }
  const id = sdk.id();
  const comment = { ...input, id, created_at: Date.now() };
  const last = volumes.at(-1);
  const { description, rollover } = encodeChange(
    [...(last?.comments ?? []), comment],
    comment,
  );
  if (last && !rollover) {
    await sdk.apply([{ op: "task.update", id: last.id, description }]);
    await setCount(sdk, taskId, comments.length + 1);
  } else {
    await createVolume(
      sdk,
      taskId,
      request,
      index,
      folder?.id,
      description,
      comments.length + 1,
    );
  }
  return { id, ...notice };
}

export async function createVolume(
  sdk: Nt,
  taskId: string,
  request: Request,
  index: string[],
  existingFolderId: string | undefined,
  description: string,
  total: number,
  ops: PluginOp[] = [],
) {
  const key = prefix + taskId;
  const folderId = existingFolderId ?? sdk.id();
  const volumeId = sdk.id();
  if (!existingFolderId)
    ops.push({
      op: "folder.create",
      id: folderId,
      name: "Task Comments",
      access: "hidden",
    });
  ops.push({
    op: "task.create",
    id: volumeId,
    title: "Comments",
    folder_id: folderId,
    description,
  });
  const pending = {
    request: await digest(request.payload),
    requestId: await digest(request.id),
    source: request.source ?? null,
    volumeId,
    folderId,
    index: await digest(JSON.stringify(index)),
    description: await digest(description),
    applied: false,
  };
  await sdk.device.storage.set(key, pending);
  await sdk.apply(ops);
  await sdk.device.storage.set(key, { ...pending, applied: true });
  await sdk.storage.set(taskId, [...index, volumeId]);
  await setCount(sdk, taskId, total);
  await sdk.device.storage.remove(key);
}
