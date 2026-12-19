import type { Nt, PluginOp } from "@nexttodo/plugin";
import { setCount } from "./badges.ts";

export type Comment = {
  id: string;
  role: "user" | "agent";
  author: string;
  body: string;
  request_id: string;
  created_at: number;
};

async function load(sdk: Nt, taskId: string) {
  const data = await sdk.data();
  const task = data.tasks.find((t) => t.id === taskId);
  if (!task) throw new Error("Task unavailable");
  let parent = task.folder_id;
  const seen = new Set<string>();
  while (parent) {
    const ancestor = data.folders.find((f) => f.id === parent);
    if (!ancestor || seen.has(parent) || ancestor.plugin?.access === "hidden")
      throw new Error("Task unavailable");
    seen.add(parent);
    parent = ancestor.parent_id;
  }
  const folder = data.folders.find(
    (f) => f.plugin?.id === sdk.context.plugin && f.plugin.access === "hidden",
  );
  const index = await sdk.storage.get(taskId);
  if (index === undefined) return { folder, comments: [] as Comment[] };
  if (!Array.isArray(index) || index.length !== 1)
    throw new Error("Invalid comment index");
  const volume = data.tasks.find((t) => t.id === index[0]);
  if (!folder || !volume || volume.folder_id !== folder.id)
    throw new Error("Comment volume unavailable");
  const record = JSON.parse(volume.description);
  if (
    record.version !== 1 ||
    record.task_id !== taskId ||
    !Array.isArray(record.comments)
  )
    throw new Error("Invalid comment volume");
  const comments: Comment[] = record.comments;
  return { comments, folder, volume };
}

export async function listComments(sdk: Nt, taskId: string) {
  const { comments } = await load(sdk, taskId);
  return { comments, total: comments.length };
}

export async function addComment(
  sdk: Nt,
  taskId: string,
  input: Omit<Comment, "id" | "created_at">,
) {
  const { comments, folder, volume } = await load(sdk, taskId);
  if (!input.body.trim() || !input.author.trim() || !input.request_id.trim())
    throw new Error("Expected nonempty text");
  const previous = comments.find((c) => c.request_id === input.request_id);
  if (previous) {
    if (
      previous.role !== input.role ||
      previous.author !== input.author ||
      previous.body !== input.body
    )
      throw new Error("Request ID conflict");
    await setCount(sdk, taskId, comments.length);
    return { id: previous.id };
  }
  const id = sdk.id();
  comments.push({ ...input, id, created_at: Date.now() });
  const description = JSON.stringify({ version: 1, task_id: taskId, comments });
  if (Array.from(description).length > 20000)
    throw new Error("Comment volume full");
  const ops: PluginOp[] = [];
  const folderId = folder?.id ?? sdk.id();
  if (!folder)
    ops.push({
      op: "folder.create",
      id: folderId,
      name: "Task Comments",
      access: "hidden",
    });
  const volumeId = volume?.id ?? sdk.id();
  if (volume) ops.push({ op: "task.update", id: volumeId, description });
  else
    ops.push({
      op: "task.create",
      id: volumeId,
      title: "Comments",
      folder_id: folderId,
      description,
    });
  await sdk.apply(ops);
  if (!volume) await sdk.storage.set(taskId, [volumeId]);
  await setCount(sdk, taskId, comments.length);
  return { id };
}
