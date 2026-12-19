# Task Comments for NextTodo

[中文](README.md)

A standalone comments panel in [NextTodo](https://github.com/JunieXD/NextTodo) task details. This preview displays a placeholder. Reading and writing comments are still in development.

## Local development

Use Node.js 22.12+ and npm.

```sh
npm ci
npm run dev
```

Follow the terminal instructions to connect to NextTodo. Run `npm run build` to create `dist/plugin.zip`, then `npm run check` to validate it.

The manifest requires plugin API 1.2 and requests read access for the task detail panel. This preview does not read or modify task contents.

## Credits

Based on the [official NextTodo plugin template](https://github.com/JunieXD/nexttodo-plugin-template/tree/5ee01d1dcc56a2933d2caad27587a1cc3d757561). The template code is covered by its [MIT license](LICENSE.template).
