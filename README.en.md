# Task Comments for NextTodo

[中文](README.md)

Keep progress notes and review feedback on a [NextTodo](https://github.com/JunieXD/NextTodo) task. Reply in the app or let an agent respond through the CLI. Comments sync through NextTodo without changing the task description, status, tags or dependencies.

![Task details in light mode show the latest reply. All comments in dark mode shows the full conversation and export buttons.](docs/images/comments-en.png)

## Installation

Open **Settings → Plugins → Add plugin** in NextTodo and choose an installation method.

- **Install from GitHub**. Enter `ScreamWolf/nexttodo-comment` for automatic updates.
- **Install from file**. Select `plugin.zip` from [Releases](https://github.com/ScreamWolf/nexttodo-comment/releases) or build `dist/plugin.zip` locally. You can also run `nexttodo install dist/plugin.zip`. For upgrades, choose **Update from file** on the plugin details page.

Enable **Task Comments** and grant read access to the task. File and GitHub installations have different plugin IDs. Export before switching sources. The plugin does not migrate comments automatically.

## Usage

1. Open a task, type Markdown such as `The **homepage** is ready. Can you check it on mobile?` and choose **Post**. You can edit and delete comments on desktop and mobile.
2. Choose **Quote reply** from the **···** menu. The author and quoted text appear at the start of your draft as editable Markdown. Editing or deleting the original later leaves the posted quote intact.
3. The task list shows `💬 99+` above 99 comments. Task details preview the latest reply with up to three lines of text and one line of quoted material. Open **All comments** at the latest reply to browse earlier posts and see up to three lines per quote.
4. Choose **Export JSON** or **Export Markdown** in **All comments** to save the entire discussion, including full quotes, without loading each page.

### Editing and referencing tasks

Focus the composer to reveal the toolbar. Select lines to toggle checklists, bullets or numbered lists, change indentation or undo text edits and reference changes. Use the chain icon to pick one or more tasks in NextTodo. Remove a reference with ×. Include a message before posting.

Select a posted card to open the task. Task details show the first card. **All comments** shows the rest. References do not create dependencies. A missing or inaccessible task appears as **Task unavailable**.

## Permissions and data

The plugin uses API 1.2 and requests only read permission. It links comments by task UUID and splits them into volumes in its own hidden folder. NextTodo handles sync without an extra service. Each volume holds up to 20,000 Unicode code points including JSON escapes and metadata. If a post is too long, split the draft before closing the window.

Deleting a task retains its comments. Restore the same UUID to see them again. Export before reinstalling. The plugin warns about incompatible records and skips them, leaving the originals intact so you can start posting again. It does not migrate old records or merge concurrent edits across devices.

## Agent commands

Keep a client open and unlocked with the plugin enabled. Offline requests are never queued. Set `PLUGIN` to the installed plugin ID, replace 42 with the task number, and use the returned `id` for `TASK_UUID`. Replace `REQUEST_UUID` with a fresh unique value for each write.

```sh
nexttodo plugins --json
nexttodo show 42 --json
nexttodo plugin-run "$PLUGIN" list_comments '{"task_id":"TASK_UUID"}' --json
nexttodo plugin-run "$PLUGIN" add_comment '{"task_id":"TASK_UUID","author":"Reviewer","body":"Ready for review","request_id":"REQUEST_UUID"}' --json
```

- To reference tasks on add or edit, include `"references":["TASK_UUID_1","TASK_UUID_2"]` with distinct task UUIDs. Omit the field on edit to preserve references or pass `[]` to clear them. Listing and both export formats retain the IDs.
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

Developer mode previews changes only on the same computer. To update mobile devices, rebuild and install the new ZIP over the existing file installation without uninstalling first.

Follow the terminal instructions to connect to NextTodo. Run `npm run build` to create `dist/plugin.zip`, then `npm run check -- --strict` to validate it.

Run `npm test` for the full suite. The command below posts twelve comments of about 3,000 Chinese characters each across three volumes, reads two pages and checks batch, index and badge write counts. Timings cover the in-memory SDK fixture only and exclude sync and rendering.

```sh
node --experimental-strip-types --test --test-name-pattern="daily multi-volume" test/comments.test.mjs
```

## License and credits

Copyright © 2026 ScreamWolf. Licensed under the [MIT License](https://github.com/ScreamWolf/nexttodo-comment/blob/main/LICENSE).

Based on the [official NextTodo plugin template](https://github.com/JunieXD/nexttodo-plugin-template/tree/5ee01d1dcc56a2933d2caad27587a1cc3d757561). The template code is covered by its [MIT license](https://github.com/ScreamWolf/nexttodo-comment/blob/main/LICENSE.template).

MIT License

Copyright (c) 2026 ScreamWolf

Copyright (c) 2026 JunieXD (NextTodo plugin template)

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
