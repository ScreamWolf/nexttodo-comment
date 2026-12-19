import type { Badge, Nt } from "@nexttodo/plugin";

export function countBadge(count: number): Badge | null {
  if (!count) return null;
  const text = count > 99 ? "💬 99+" : `💬 ${count}`;
  return { text, color: "neutral" };
}

export async function setCount(sdk: Nt, taskId: string, count: number) {
  await sdk.badges.set(taskId, countBadge(count));
}
