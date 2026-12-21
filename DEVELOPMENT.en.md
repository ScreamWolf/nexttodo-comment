# Local development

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
