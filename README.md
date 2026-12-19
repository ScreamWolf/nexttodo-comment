# NextTodo 任务评论

[English](README.en.md)

为 [NextTodo](https://github.com/JunieXD/NextTodo) 的任务详情添加独立评论区。当前版本仅展示面板占位提示，尚未实现评论读写。

## 本地开发

使用 Node.js 22.12+ 和 npm。

```sh
npm ci
npm run dev
```

按终端提示连接 NextTodo 开发环境。运行 `npm run build` 生成 `dist/plugin.zip`，再用 `npm run check` 检查安装包。

清单要求插件接口 1.2，声明读取权限以在任务详情中显示面板。当前预览不读取或修改任务内容。

## 来源

基于 [NextTodo 官方插件模板](https://github.com/JunieXD/nexttodo-plugin-template/tree/5ee01d1dcc56a2933d2caad27587a1cc3d757561)。模板代码遵循 [MIT 许可](LICENSE.template)。
