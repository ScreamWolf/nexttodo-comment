# NextTodo 事项评论

[English](README.en.md)

在 [NextTodo](https://github.com/JunieXD/NextTodo) 的事项下记录进度、讨论修改，也可以让 Agent 通过 CLI 回复。评论随 NextTodo 同步，事项描述、状态、标签和依赖保持原样。

![浅色的事项详情显示最新回复，深色的全部评论展示完整对话与导出入口](docs/images/comments-zh.png)

## 安装

在 NextTodo 中打开 **设置 → 插件 → 添加插件**，选择一种安装方式。

- **从 GitHub 安装**。输入 `ScreamWolf/nexttodo-comment`。此方式支持自动更新。
- **从文件安装**。选择[发布页](https://github.com/ScreamWolf/nexttodo-comment/releases)中的 `plugin.zip` 或自行构建的 `dist/plugin.zip`。也可以运行 `nexttodo install dist/plugin.zip`。升级时在插件详情页选择「从文件更新」。

启用「事项评论」并允许读取目标事项。两种来源的插件 ID 不同，切换前请先导出评论。插件不会自动迁移历史记录。

## 使用

1. 打开事项详情，在评论框中输入 Markdown，例如 `**首页改版**已经完成，帮我检查一下手机端。`，点击「发表」。手机和电脑都支持编辑和删除。
2. 在评论的「···」菜单选择「引用回复」。作者和原文会作为可编辑的 Markdown 摘录插入草稿开头。原评论后续的修改或删除不会改变已经发表的引用。
3. 事项列表的评论数超过 99 时显示 `💬 99+`。详情只预览最新一条，正文最多三行，引用一行。点击「全部评论」从最新回复向前翻阅，引用最多显示三行。
4. 在「全部评论」中选择「导出 JSON」或「导出 Markdown」，即可保存该事项的全部评论，包括完整引用，无需逐页加载。

### 编辑与引用事项

点击输入框展开工具栏，选中多行即可切换待办、无序或有序列表，调整缩进或撤销文字和事项引用的增删。点击链条图标，用 NextTodo 的选择器添加一个或多个事项。引用显示在正文下方，点击 × 可移除。请填写正文后再发表。

点击已发表的事项卡片可打开原事项。详情预览第一张卡片，打开「全部评论」查看其余引用。引用不会创建前置或后续依赖。无法读取的事项显示为「事项不可用」。

## 权限与数据

插件使用接口 1.2，仅申请读取权限。评论按事项 UUID 关联，自动分卷写入插件自己的隐藏文件夹，通过 NextTodo 同步，无需额外服务。每卷上限为 20,000 个 Unicode 码点，包含 JSON 转义和元数据。单条过长时请在当前窗口中拆分草稿后发送。

删除事项后保留评论，按原 UUID 恢复事项即可重新查看。重装前建议导出。发现不兼容的旧记录时，插件会提示并跳过，保留原数据，允许继续发新评论。插件不迁移旧记录，也不合并多端并发修改。

## Agent 命令

保持至少一个客户端打开、解锁并启用插件。离线请求不会排队。将 `PLUGIN` 设为插件列表中的 ID，把示例编号 42 换为目标事项编号，用查询结果的 `id` 替换 `TASK_UUID`。每次写入用新的唯一值替换 `REQUEST_UUID`。

```sh
nexttodo plugins --json
nexttodo show 42 --json
nexttodo plugin-run "$PLUGIN" list_comments '{"task_id":"TASK_UUID"}' --json
nexttodo plugin-run "$PLUGIN" add_comment '{"task_id":"TASK_UUID","author":"Reviewer","body":"Ready for review","request_id":"REQUEST_UUID"}' --json
```

- 新增和编辑可传入 `"references":["TASK_UUID_1","TASK_UUID_2"]`，填入所引用事项的 UUID，不能重复。编辑时省略该字段保留原引用，传 `[]` 清空。引用 ID 会随评论返回并保留在两种导出中。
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

开发者模式只预览同一台电脑上的改动。要在手机上使用新版，请重新构建并用同一安装包来源覆盖更新，无需卸载。

按终端提示连接 NextTodo 开发环境。运行 `npm run build` 生成 `dist/plugin.zip`，再用 `npm run check -- --strict` 检查安装包。

用 `npm test` 运行测试。以下命令复现三卷讨论，连续提交 12 条约 3,000 字的评论，读取两页，校验批量写入、索引更新和徽标更新次数。输出耗时仅反映内存 SDK 替身，不含真实同步或界面渲染。

```sh
node --experimental-strip-types --test --test-name-pattern="daily multi-volume" test/comments.test.mjs
```

## 许可与来源

本项目采用 [MIT 许可证](https://github.com/ScreamWolf/nexttodo-comment/blob/main/LICENSE)，版权归 ScreamWolf 所有。

基于 [NextTodo 官方插件模板](https://github.com/JunieXD/nexttodo-plugin-template/tree/5ee01d1dcc56a2933d2caad27587a1cc3d757561)。模板代码遵循 [MIT 许可](https://github.com/ScreamWolf/nexttodo-comment/blob/main/LICENSE.template)。
