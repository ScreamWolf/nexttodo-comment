import type { Nt } from "@nexttodo/plugin";
export async function setCount(sdk: Nt, taskId: string, count: number) {
  await sdk.badges.set(
    taskId,
    count ? { text: String(count), color: "neutral" } : null,
  );
}
