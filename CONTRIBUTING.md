# Contributing to Usun Terminal

Thanks for wanting to help. Bug reports, ideas, completions for more commands, translations and code are all welcome.

## Before you start

Usun has a few [house rules](README.md#principles). A pull request that breaks one of them won't be merged, however good it is:

- **No accounts and no telemetry.** The app never phones home, and never sends anything about what you run.
- **Your data stays on your Mac.** Settings, profiles, tabs and history live in the app's local data folder.
- **No AI that lets itself in.** Any future AI feature is off by default, uses the user's own key and only sees what they give it.
- **No automatic connections** to other services.

For anything bigger than a small fix, please [open an issue](../../issues/new/choose) first so we can agree on the idea before you spend time on it.

## Setting up

You need macOS, [Node.js](https://nodejs.org) 20+, [Rust](https://rustup.rs) and the Xcode Command Line Tools.

```bash
git clone https://github.com/galto4ir/usun-terminal.git
cd usun-terminal
npm install
npm run tauri dev
```

[How it works](README.md#how-it-works) and [Project layout](README.md#project-layout) in the README explain where things live. To add suggestions for a new command, see [Adding completions for a command](README.md#adding-completions-for-a-command).

## Making a change

1. Fork the repo and create a branch from `main`, such as `fix/tab-close` or `feat/fish-support`.
2. Keep the change focused: one fix or feature per pull request.
3. Check that it builds:
   ```bash
   npm run build                                   # TypeScript + Vite
   (cd src-tauri && cargo check && cargo clippy)   # Rust
   ```
4. Try it in the real app with `npm run tauri dev`. For scrolling or redraw changes, run the [stress test](README.md#stress-test).
5. **Add a line to [CHANGELOG.md](CHANGELOG.md)** under `[Unreleased]` (Added / Changed / Fixed). Write it for users: say what they will notice, not which function changed.
6. If you add or change something visible in the app, add the Mongolian text in `src/i18n.ts` too. If you don't speak Mongolian, leave the English and say so in the pull request, and we'll translate it.
7. Open a pull request and fill in the template.

## Style

- TypeScript in `src/`, Rust in `src-tauri/src/`. Match the code around your change.
- Write commit messages in plain English that say what changed for the user, for example "Ask before closing a tab that is running a program".
- No new runtime dependencies without a good reason. Usun is meant to stay small and fast.

## The name and icon

The code is MIT licensed, but the **Usun name and icons are not** (see [TRADEMARKS.md](TRADEMARKS.md)). Contributions to this repo are fine. If you publish your own fork, give it your own name and icon.

## License of contributions

By opening a pull request, you agree that your contribution is released under the project's [MIT License](LICENSE).
