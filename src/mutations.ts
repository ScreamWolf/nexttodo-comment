import { setCount } from "./badges.ts";
import type { Nt } from "@nexttodo/plugin";
import {
  createVolume,
  digest,
  checkRequest,
  load,
  recoverTask,
  encode,
  encodeChange,
  write,
} from "./comments.ts";

type Target = { comment_id: string; request_id: string };

export function editComment(
  sdk: Nt,
  task: string,
  input: Target & { body: string; references?: string[] },
) {
  return write(sdk, async () => {
    const { comment_id: id, request_id, body } = input;
    if (!body.trim() || !request_id.trim() || !id.trim())
      throw Error("Expected nonempty text");
    const request = {
      id: request_id,
      source: id,
      payload: JSON.stringify(["edit", request_id, id, body, ...(input.references ? [input.references] : [])]),
    };
    await recoverTask(sdk, task, request);
    const { volumes, comments, folder, index, notice } = await load(sdk, task);
    const source = volumes.find((v) => v.comments.some((c) => c.id === id));
    if (!source) throw Error("Comment unavailable");
    const previous = await checkRequest(sdk, task, comments, request_id);
    if (previous) {
      const hash = await digest(request_id);
      const receipt = previous.previous_edits?.find((e) => e.request === hash);
      if (
        previous.id !== id ||
        (receipt
          ? receipt.body !== (await digest(body)) ||
            (input.references && receipt.refs !== await digest(JSON.stringify(input.references)))
          : previous.edit_request_id !== request_id || previous.body !== body ||
            (input.references && JSON.stringify(previous.references ?? []) !== JSON.stringify(input.references)))
      )
        throw Error("Request ID conflict");
      return { id, ...notice };
    }
    const current = source.comments.find((c) => c.id === id)!;
    const next = {
      ...current,
      ...(input.references && { references: input.references }),
      body,
      edited_at: Date.now(),
      edit_request_id: request_id,
    };
    if (current.edit_request_id) {
      next.previous_edits = [
        ...(current.previous_edits ?? []),
        {
          request: await digest(current.edit_request_id),
          body: await digest(current.body),
          refs: await digest(JSON.stringify(current.references ?? [])),
        },
      ].slice(-8);
    }
    const updated = source.comments.map((c) => (c === current ? next : c));
    const { description, rollover } = encodeChange(updated, next);
    if (rollover) {
      await createVolume(
        sdk,
        task,
        request,
        index,
        folder!.id,
        description,
        comments.length,
        [
          {
            op: "task.update",
            id: source.id,
            description: encode(updated.filter((c) => c.id !== id)),
          },
        ],
      );
    } else await sdk.apply([{ op: "task.update", id: source.id, description }]);
    return { id, ...notice };
  });
}

export function deleteComment(sdk: Nt, task: string, input: Target) {
  return write(sdk, async () => {
    const { comment_id: id, request_id } = input;
    if (!id.trim() || !request_id.trim()) throw Error("Expected nonempty text");
    await recoverTask(sdk, task, {
      id: request_id,
      payload: JSON.stringify(["delete", request_id, id]),
    });
    const { comments, volumes, notice } = await load(sdk, task);
    const source = volumes.find((v) => v.comments.some((c) => c.id === id));
    await checkRequest(sdk, task, comments, request_id, id);
    // Keep the (possibly empty) volume indexed. The same deletion can be retried
    // safely even if the host lost the response or updating the badge failed.
    if (source)
      await sdk.apply([
        {
          op: "task.update",
          id: source.id,
          description: encode(source.comments.filter((c) => c.id !== id)),
        },
      ]);
    await setCount(sdk, task, comments.length - (source ? 1 : 0));
    return { id, ...notice };
  });
}
