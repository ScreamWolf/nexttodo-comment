import { setCount } from "./badges.ts";
import type { Nt } from "@nexttodo/plugin";
import {
  createVolume,
  load,
  recoverTask,
  encode,
  serializeWrite,
} from "./comments.ts";

type Target = { comment_id: string; request_id: string };

export function editComment(
  sdk: Nt,
  task: string,
  input: Target & { body: string },
) {
  return serializeWrite(async () => {
    const { comment_id: id, request_id, body } = input;
    if (!body.trim() || !request_id.trim() || !id.trim())
      throw Error("Expected nonempty text");
    const request = JSON.stringify(["edit", request_id, id, body]);
    await recoverTask(sdk, task, request);
    const { volumes, comments, folder, index, notice } = await load(sdk, task);
    const source = volumes.find((v) => v.comments.some((c) => c.id === id));
    if (!source) throw Error("Comment unavailable");
    const previous = comments.find(
      (c) => c.edit_request_id === request_id || c.request_id === request_id,
    );
    if (previous) {
      if (
        previous.id !== id ||
        previous.edit_request_id !== request_id ||
        previous.body !== body
      )
        throw Error("Request ID conflict");
      return { id, ...notice };
    }
    const updated = source.comments.map((c) =>
      c.id === id
        ? { ...c, body, edited_at: Date.now(), edit_request_id: request_id }
        : c,
    );
    const description = encode(updated);
    const move = updated.length > 1 && Array.from(description).length > 18000;
    const destination = move
      ? encode(updated.filter((c) => c.id === id))
      : description;
    if (Array.from(destination).length > 20000)
      throw Error("Comment exceeds 20,000 code points including metadata");
    if (move) {
      await createVolume(
        sdk,
        task,
        request,
        index,
        folder!.id,
        destination,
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
  return serializeWrite(async () => {
    const { comment_id: id, request_id } = input;
    if (!id.trim() || !request_id.trim()) throw Error("Expected nonempty text");
    await recoverTask(sdk, task);
    const { comments, volumes, notice } = await load(sdk, task);
    const source = volumes.find((v) => v.comments.some((c) => c.id === id));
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
