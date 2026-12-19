# Task Comments for NextTodo

[中文](README.md)

Discuss progress in [NextTodo](https://github.com/JunieXD/NextTodo) without changing task descriptions, status, tags or dependencies. Post, edit and delete Markdown comments on desktop or phone. The task list shows the count and task details preview up to three lines of the latest comment. Choose **All comments** to load earlier comments or export the entire discussion as JSON or Markdown.

Choose **Quote reply** from a comment’s **···** menu to insert an editable Markdown excerpt before your draft. Task details show one line of quoted text and **All comments** shows up to three. Editing and exporting preserve the full snapshot even if the original changes or is deleted.

## Installation and data

Run `nexttodo install dist/plugin.zip` with the package built below. Enable the plugin and grant read access to the task in the client. The plugin uses API 1.2 and requests only read permission. It links comments by task UUID and splits them into volumes in its own hidden folder. NextTodo handles sync without an extra service. Each volume holds up to 20,000 Unicode code points including JSON escapes and metadata. If a post is too long, split the draft before closing the window.

Deleting a task retains its comments. Restore the same UUID to see them again. Export before reinstalling or switching sources. The plugin warns about incompatible records and skips them, leaving the originals intact so you can start posting again. It does not migrate old records or merge concurrent edits across devices.

Developer mode previews changes only on the same computer. To update mobile devices, rebuild and install the new ZIP over the existing file installation without uninstalling first.

## Agent commands

Keep a client open and unlocked with the plugin enabled. Offline requests are never queued. Set `PLUGIN` to the installed plugin ID, replace 42 with the task number, and use the returned `id` for `TASK_UUID`. Replace `REQUEST_UUID` with a fresh unique value for each write.

```sh
nexttodo plugins --json
nexttodo show 42 --json
nexttodo plugin-run "$PLUGIN" list_comments '{"task_id":"TASK_UUID"}' --json
nexttodo plugin-run "$PLUGIN" add_comment '{"task_id":"TASK_UUID","author":"Reviewer","body":"Ready for review","request_id":"REQUEST_UUID"}' --json
```

- Read oldest first. Pass `result.next_cursor` as `cursor` until it returns null.
- Adding returns `result.id`. Use `edit_comment` with `task_id`, `comment_id`, `body` and `request_id`. For `delete_comment`, omit `body`. Display names are unverified.
- After a timeout, read back first. Retry the same operation with identical arguments including `request_id`. If the CLI also supplies a `--request-id` flag, include it as instructed.
- Each live comment tracks its last nine edits. Each device remembers the last 32 delete requests across tasks. Check current content before retrying older writes. Concurrent writes on one device may return busy. Retry later. The two-minute guard cannot coordinate across devices or cover longer suspensions. If listing or exporting reports a pending volume, retry the interrupted operation first.

## Local development

Use Node.js 22.12+ and npm.

```sh
npm ci
npm run dev
```

Follow the terminal instructions to connect to NextTodo. Run `npm run build` to create `dist/plugin.zip`, then `npm run check` to validate it.

Run `npm test` for the full suite. The command below posts twelve comments of about 3,000 Chinese characters each across three volumes, reads two pages and checks batch, index and badge write counts. Timings cover the in-memory SDK fixture only and exclude sync and rendering.

```sh
node --experimental-strip-types --test --test-name-pattern="daily multi-volume" test/comments.test.mjs
```

## Credits

Based on the [official NextTodo plugin template](https://github.com/JunieXD/nexttodo-plugin-template/tree/5ee01d1dcc56a2933d2caad27587a1cc3d757561). The template code is covered by its [MIT license](LICENSE.template).
