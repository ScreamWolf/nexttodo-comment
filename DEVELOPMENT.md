# 本地开发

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
