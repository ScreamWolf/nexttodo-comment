import type { Badge, Json, Nt } from "@nexttodo/plugin";
import { registerActions } from "./actions.ts";
import {
  recoverPending,
  serializeWrite,
  load,
  taskSnapshot,
  visibleTask,
} from "./comments.ts";

export async function reconcileCounts(
  sdk: Nt,
  reading?: () => Promise<void> | undefined,
  changed?: Set<string>,
) {
  const keys = await sdk.storage.keys();
  if (changed && !keys.some((key) => changed.has(key))) return;
  const current = new Map(
    (await sdk.badges.list()).map((row) => [row.task, row.badge]),
  );
  const indexes = new Map<string, Json | undefined>();
  const claimed = new Set<string>(),
    conflicts = new Set<string>();
  // Include even inaccessible originals in ownership checks. Read each key once.
  for (let i = 0; i < keys.length; i += 16) {
    await Promise.all(
      keys.slice(i, i + 16).map(async (key) => {
        const index = await sdk.storage.get(key);
        indexes.set(key, index);
        if (Array.isArray(index))
          for (const id of index) {
            if (typeof id !== "string") continue;
            if (claimed.has(id)) conflicts.add(id);
            claimed.add(id);
          }
      }),
    );
  }
  const snapshot = { ...taskSnapshot(await sdk.data()), indexes, conflicts };
  const changes: [string, Badge | null][] = [];
  let failure;
  for (const task of changed ?? new Set([...keys, ...current.keys()])) {
    const original = snapshot.tasks.get(task);
    if (!original || !visibleTask(snapshot.data, original)) continue;
    try {
      const total = (await load(sdk, task, snapshot)).comments.length;
      const previous = current.get(task);
      if (!total) {
        if (previous) changes.push([task, null]);
      } else if (
        previous?.text !== String(total) ||
        previous.color !== "neutral"
      )
        changes.push([task, { text: String(total), color: "neutral" }]);
    } catch (error) {
      failure ??= error;
    }
  }
  for (let i = 0; i < changes.length; i += 100) {
    // A read-only action can begin while the snapshot is being loaded.
    let active;
    while ((active = reading?.())) await active;
    await sdk.badges.set(Object.fromEntries(changes.slice(i, i + 100)));
  }
  if (failure) throw failure;
}

export async function startBackground(sdk: Nt) {
  await recoverPending(sdk).catch(console.error);
  // The host runs one action at a time. Release writes after it receives the reply.
  let active: Promise<void> | undefined;
  registerActions(sdk, () => {
    let finish!: () => void;
    const done = new Promise<void>((resolve) => {
      finish = resolve;
    });
    active = done;
    return () => {
      if (active === done) active = undefined;
      finish();
    };
  });

  const refresh = (changed?: Set<string>) =>
    serializeWrite(() => reconcileCounts(sdk, () => active, changed)).catch(
      console.error,
    );
  sdk.on("changed", ({ tasks, folders }) =>
    refresh(folders.length ? undefined : new Set(tasks)),
  );
  await refresh();
}
