import { editComment, deleteComment } from "./mutations.ts";
import type { Nt, Json } from "@nexttodo/plugin";
import { listComments, addComment, validReferences } from "./comments.ts";
function references(value: Json | undefined) {
  if (value === undefined) return {};
  if (!validReferences(value)) throw Error("Expected unique task UUIDs in references");
  return { references: value };
}

function required(value: Json) {
  if (typeof value !== "string" || !value.trim())
    throw new Error("Expected nonempty text");
  return value;
}
async function page(sdk: Nt, taskId: string, cursor: Json | undefined) {
  const { comments, total, ...notice } = await listComments(sdk, taskId);
  const start =
    cursor === undefined ? 0 : comments.findIndex((c) => c.id === cursor) + 1;
  if (cursor !== undefined && !start) throw new Error("Invalid comment cursor");
  const encoder = new TextEncoder();
  let end = start;
  // Binary search the serialized result so the envelope and cursor count too.
  let high = Math.min(total, start + 500);
  function result(until: number) {
    return {
      comments: comments.slice(start, until),
      total,
      ...notice,
      next_cursor: until < total ? comments[until - 1].id : null,
    };
  }
  while (end < high) {
    const mid = Math.ceil((end + high) / 2);
    if (encoder.encode(JSON.stringify(result(mid))).length < 100000) end = mid;
    else high = mid - 1;
  }
  if (start < total && start === end)
    throw new Error("Comment too large to return");
  return result(end);
}

export function registerActions(sdk: Nt, beginRead?: () => () => void) {
  sdk.actions.handle("list_comments", async (args) => {
    const endRead = beginRead?.();
    try {
      return await page(sdk, required(args.task_id), args.cursor);
    } finally {
      if (endRead) setTimeout(endRead, 0);
    }
  });
  sdk.actions.handle("add_comment", async (args) =>
    addComment(sdk, required(args.task_id), {
      role: "agent",
      author: required(args.author),
      body: required(args.body),
      ...references(args.references),
      request_id: required(args.request_id),
    }),
  );
  sdk.actions.handle("edit_comment", async (args) =>
    editComment(sdk, required(args.task_id), {
      comment_id: required(args.comment_id),
      request_id: required(args.request_id),
      body: required(args.body),
      ...references(args.references),
    }),
  );
  sdk.actions.handle("delete_comment", async (args) =>
    deleteComment(sdk, required(args.task_id), {
      comment_id: required(args.comment_id),
      request_id: required(args.request_id),
    }),
  );
}
