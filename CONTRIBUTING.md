# Contribuir / Contributing

1. `npm ci` and `npm start` (Node 24 or later).
2. Add or adjust a test for what you change. `test/unit` covers logic, `test/e2e` drives the real app.
3. Run `npm run check` and `npm run test:e2e` before opening a pull request.
4. Every visible text goes through `t('español', 'English')`.
5. After changing a shipped dependency, run `npm run notices`.

| Folder | Contents |
|---|---|
| `src/main` | Capture, recording, library, files. The only code with access to the system |
| `src/main/native` | Pointer, windows, clicks and scrolling, in a separate process |
| `src/preload` | The narrow bridge between both sides |
| `src/renderer/engine` | Drawing, pixels, text recognition and video |
| `src/renderer/editor`, `views` | Interface |
| `src/shared` | Types and logic without a window |
