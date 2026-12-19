import type { Nt } from "@nexttodo/plugin";
import { listComments, type Comment } from "./comments.ts";

function publicFields(comment: Comment & { edited_at?: number }) {
  const { id, role, author, created_at, edited_at, body, references } = comment;
  return { id, role, author, created_at, edited_at, body, references };
}

function markdown(
  task: string,
  comments: ReturnType<typeof publicFields>[],
  warning?: string,
) {
  const sections = comments.map(
    ({ id, role, author, created_at, edited_at, body, references }) => {
      const name = author
        .replace(/[\r\n]/g, " ")
        .replace(/[\\`*_[\]<>!&]/g, "\\$&");
      const created = new Date(created_at).toISOString();
      const edit =
        edited_at == null
          ? ""
          : " · edited " + new Date(edited_at).toISOString();
      const related = references?.length ? "\n\nRelated tasks: " + references.join(", ") : "";
      return `## ${id}\n\n${role} · ${name} · ${created}${edit}\n\n${body}${related}`;
    },
  );
  return (
    [`# ${task}`, ...(warning ? ["> " + warning] : []), ...sections].join(
      "\n\n",
    ) + "\n"
  );
}

export async function exportComments(
  sdk: Nt,
  task: string,
  format: "json" | "md",
) {
  const result = await listComments(sdk, task);
  if (sdk.context.task !== task) return;
  const { warning } = result;
  const comments = result.comments.map(publicFields);
  const text =
    format === "json"
      ? JSON.stringify({ task_id: task, comments, warning }, null, 2)
      : markdown(task, comments, warning);
  const type =
    format === "json" ? "application/json" : "text/markdown;charset=utf-8";
  await sdk.files.save(
    new Blob([text], { type }),
    `comments-${task}.${format}`,
  );
}
