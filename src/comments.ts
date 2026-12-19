import type { Data, Json, Nt, PluginOp } from "@nexttodo/plugin";
import { setCount } from "./badges.ts";

export type Comment = {
  id: string;
  role: "user" | "agent";
  author: string;
  body: string;
  request_id: string;
  created_at: number;
  edited_at?: number;
  edit_request_id?: string;
};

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
  snapshot?: ReturnType<typeof taskSnapshot> & {
    indexes: Map<string, Json | undefined>;
    conflicts: Set<string>;
  },
) {
  const { data, tasks } = snapshot ?? taskSnapshot(await sdk.data());
  const task = tasks.get(taskId);
  if (!task || !visibleTask(data, task)) throw new Error("Task unavailable");
  const folder = data.folders.find(
    (f) => f.plugin?.id === sdk.context.plugin && f.plugin.access === "hidden",
  );
  const index =
    (snapshot ? snapshot.indexes.get(taskId) : await sdk.storage.get(taskId)) ??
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
  if (snapshot) {
    if (index.some((id) => snapshot.conflicts.has(id)))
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
        Number.isSafeInteger(c.created_at) &&
        (c.edited_at === undefined || Number.isSafeInteger(c.edited_at)) &&
        (c.edit_request_id === undefined ||
          typeof c.edit_request_id === "string") &&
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

export async function listComments(sdk: Nt, taskId: string) {
  const { comments, notice } = await load(sdk, taskId);
  return { comments, total: comments.length, ...notice };
}

const prefix = "volume:";
async function digest(value: string) {
  const bytes = new TextEncoder().encode(value);
  return Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)),
  )
    .map((n) => n.toString(16).padStart(2, "0"))
    .join("");
}

// The local journal contains only identifiers and hashes. Never recreate content
// at startup: only attach a known, already committed hidden volume.
export async function recoverTask(sdk: Nt, taskId: string, request?: string) {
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
    if (pending.applied) throw new Error("Pending volume unavailable");
    if (request === undefined || pending.request !== (await digest(request)))
      throw new Error("Pending request conflict: retry the original request");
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

export function recoverPending(sdk: Nt) {
  return serializeWrite(() => recoverAll(sdk));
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
  input: Pick<Comment, "body" | "role" | "author" | "request_id">,
) {
  return serializeWrite(() => append(sdk, taskId, input));
}

async function append(
  sdk: Nt,
  taskId: string,
  input: Pick<Comment, "body" | "role" | "author" | "request_id">,
) {
  if (!input.body.trim() || !input.author.trim() || !input.request_id.trim())
    throw new Error("Expected nonempty text");
  const request = JSON.stringify([
    input.request_id,
    input.role,
    input.author,
    input.body,
  ]);
  await recoverTask(sdk, taskId, request);
  const { comments, folder, volumes, index, notice } = await load(sdk, taskId);
  const previous = comments.find((c) => c.request_id === input.request_id);
  if (previous) {
    if (
      previous.role !== input.role ||
      previous.author !== input.author ||
      previous.body !== input.body
    )
      throw new Error("Request ID conflict");
    await setCount(sdk, taskId, comments.length);
    return { id: previous.id, ...notice };
  }
  const id = sdk.id();
  const comment = { ...input, id, created_at: Date.now() };
  const last = volumes.at(-1);
  const combined = last ? encode([...last.comments, comment]) : "";
  const volume =
    last && Array.from(combined).length <= 18000 ? last : undefined;
  const description = volume ? combined : encode([comment]);
  if (Array.from(description).length > 20000)
    throw new Error("Comment exceeds 20,000 code points including metadata");
  if (volume) {
    await sdk.apply([{ op: "task.update", id: volume.id, description }]);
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
  request: string,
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
    request: await digest(request),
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
