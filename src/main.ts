const panel = document.querySelector<HTMLElement>("#comments")!;
panel.textContent = nt.context.language === "zh" ? "任务评论开发中" : "Task comments are in development";
