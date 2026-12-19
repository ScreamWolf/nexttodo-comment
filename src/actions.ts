import type { Nt, Json } from "@nexttodo/plugin";
import { listComments, addComment } from "./comments.ts";
function required(value: Json) {
  if (typeof value !== "string" || !value.trim())
    throw new Error("Expected nonempty text");
  return value;
}
export function registerActions(sdk: Nt) {
  sdk.actions.handle("list_comments", async (args) =>
    listComments(sdk, required(args.task_id)),
  );
  sdk.actions.handle("add_comment", async (args) =>
    addComment(sdk, required(args.task_id), {
      role: "agent",
      author: required(args.author),
      body: required(args.body),
      request_id: required(args.request_id),
    }),
  );
}
