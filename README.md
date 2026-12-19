# NextTodo 事项评论

[English](README.en.md)

在 [NextTodo](https://github.com/JunieXD/NextTodo) 事项详情中讨论进度，不改动事项描述、状态、标签或依赖。手机和电脑均可发表、编辑和删除 Markdown 评论。事项列表显示评论数，详情只预览最新一条，最多三行。点「全部评论」可阅读完整内容并向前翻页，或直接导出完整的 JSON 或 Markdown 记录。

在评论的「···」菜单选择「引用回复」，作者和正文会作为可编辑的 Markdown 摘录插入草稿开头。详情展示一行引用摘要，「全部评论」中最多展示三行。编辑与导出保留完整引用。原评论后续的修改或删除不会改变已发表的引用。

## 安装与数据

运行 `nexttodo install dist/plugin.zip` 安装下方构建的包，在客户端启用插件并允许读取目标事项。插件使用接口 1.2，仅申请读取权限。评论按事项 UUID 关联，自动分卷写入插件自己的隐藏文件夹，通过 NextTodo 同步，无需额外服务。每卷上限为 20,000 个 Unicode 码点，包含 JSON 转义和元数据。单条过长时请在当前窗口中拆分草稿后发送。

删除事项后保留评论，按原 UUID 恢复事项即可重新查看。重装或更换来源前建议导出。发现不兼容的旧记录时，插件会提示并跳过，保留原数据，允许继续发新评论。插件不迁移旧记录，也不合并多端并发修改。

开发者模式只预览同一台电脑上的改动。要在手机上使用新版，请重新构建并用同一安装包来源覆盖更新，无需卸载。

## Agent 命令

保持至少一个客户端打开、解锁并启用插件。离线请求不会排队。将 `PLUGIN` 设为插件列表中的 ID，把示例编号 42 换为目标事项编号，用查询结果的 `id` 替换 `TASK_UUID`。每次写入用新的唯一值替换 `REQUEST_UUID`。

```sh
nexttodo plugins --json
nexttodo show 42 --json
nexttodo plugin-run "$PLUGIN" list_comments '{"task_id":"TASK_UUID"}' --json
nexttodo plugin-run "$PLUGIN" add_comment '{"task_id":"TASK_UUID","author":"Reviewer","body":"Ready for review","request_id":"REQUEST_UUID"}' --json
```

- 按时间从早到晚读取。把 `result.next_cursor` 作为下次请求的 `cursor` 传入，直到返回 null。
- 新增返回 `result.id`。编辑用 `edit_comment`，传入 `task_id`、`comment_id`、`body` 和 `request_id`。删除用 `delete_comment`，省略 `body`。署名仅用于展示，不验证身份。
- 写入超时先回读。重试同一操作时保留完整参数和原 `request_id`。若 CLI 另行提示 `--request-id`，同时按提示传入该值。
- 每条存续评论保留最近 9 次编辑的重试标识。每台设备跨事项保留最近 32 个删除请求，过期后请先核对当前内容。同设备同时写入可能提示忙，请稍后重试。写入保护在两分钟后过期，无法协调跨设备或长时间挂起的写入。跨卷写入中断时，列表和导出可能提示待恢复，请先重试原操作。

## 本地开发

使用 Node.js 22.12+ 和 npm。

```sh
npm ci
npm run dev
```

按终端提示连接 NextTodo 开发环境。运行 `npm run build` 生成 `dist/plugin.zip`，再用 `npm run check` 检查安装包。

用 `npm test` 运行测试。以下命令复现三卷讨论，连续提交 12 条约 3,000 字的评论，读取两页，校验批量写入、索引更新和徽标更新次数。输出耗时仅反映内存 SDK 替身，不含真实同步或界面渲染。

```sh
node --experimental-strip-types --test --test-name-pattern="daily multi-volume" test/comments.test.mjs
```

## 来源

基于 [NextTodo 官方插件模板](https://github.com/JunieXD/nexttodo-plugin-template/tree/5ee01d1dcc56a2933d2caad27587a1cc3d757561)。模板代码遵循 [MIT 许可](LICENSE.template)。
