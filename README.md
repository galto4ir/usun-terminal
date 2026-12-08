<div align="center">

<img src="public/app-icon.png" width="128" alt="Usun Terminal icon" />

# Usun Terminal

**The terminal, reimagined around how you actually work.**

Profiles you swipe between. Commands grouped into blocks. Suggestions before you finish typing.

`macOS` · `Tauri 2` · `Rust` · `xterm.js` · `English / Монгол`

[![CI](https://github.com/galto4ir/usun-terminal/actions/workflows/ci.yml/badge.svg)](https://github.com/galto4ir/usun-terminal/actions/workflows/ci.yml)
[Website](https://galto4ir.dev/projects/usun-terminal)

[![License: MIT](https://img.shields.io/badge/license-MIT-f5a524.svg)](LICENSE)

</div>

---

## Why Usun?

Most terminals still look the same as they did decades ago: one long scroll of text, tabs across the top and a prompt you have to configure yourself. Usun Terminal takes two ideas from modern tools and brings them into one app:

- **Spaces, like a browser.** Work, personal projects and side projects each live in their own profile, with their own tabs, color, folder and environment. Swipe with two fingers to move between them.
- **An editor, not a prompt.** You type commands in a real input box at the bottom. It shows your folder and git branch, suggests as you type, and keeps every command's output grouped into its own block.

It's a native Mac app: fast to start, about 12 MB, and it runs your own `zsh` or `bash` with your own startup files.

---

## Principles

Honestly? I built Usun for me. I had a perfectly happy life with my browser and my terminal until they both started asking me to log in, offering to "help" by reading my email, and gently suggesting I upgrade to Pro Max Ultra AI. I said yes to one permission once. That was not a marriage proposal.

To be clear, I'm not against AI. I'm against AI that lets itself in.

So I packed my dotfiles and left. These are the house rules now:

- **No accounts.** You don't need to log in to type `ls`. Nobody does. Install it and it works.
- **No telemetry.** The app has no idea what you run. It doesn't want to know. What happens in `~/` stays in `~/`.
- **Your data stays on your Mac.** Profiles, tabs, history and settings live in a folder on your disk, not in someone's "cloud", which is just someone else's computer having a nice day.
- **No AI. For now.** There are zero AI features in Usun today. Nothing is reading your commands, your files or your 2 a.m. `git push --force`. I might change my mind one day (people do). If I do, the AI stays off until you switch it on, uses your own API key, and only sees what you hand it. It knocks, it wipes its feet, and it leaves when you ask.
- **No automatic connections.** Usun will never introduce itself to your email or calendar. If you want a connection, you add it yourself, one service at a time, and you can break up with it whenever you like.
- **No upsells.** No "✨ Unlock Premium" buttons. There is nothing to unlock. You already have all of it. Congratulations.

**Usun works for me. If it works for you too, that's a happy accident. Welcome aboard.**

---

## Features

### 🪐 Profiles you swipe between

<table>
<tr><td>

- The sidebar shows the **current profile's sessions** as a vertical list
- **Profile icons** sit at the bottom of the sidebar. Click one, or **swipe left/right with two fingers**, and the list slides to that profile
- Each profile has its own **icon, color, start folder and environment variables** (for example `AWS_PROFILE=work`)
- The sidebar, cursor and highlights **take on the profile's color**
- Sessions **keep running in the background** when you switch away
- **Everything is saved.** Profiles and their tabs come back after you restart the app, in every window you had open
- **Windows share profiles.** Open another window with <kbd>⌘</kbd><kbd>N</kbd>: it has the same profiles, with its own tabs

</td></tr>
</table>

### ⌨️ An input editor that helps you

- A **real text editor** for commands: click anywhere, select text, Shift+Enter for multi-line commands
- **Context bar** showing the profile, current folder, git branch and the last exit code
- **Ghost suggestions** from your history in grey. Press <kbd>→</kbd> to accept
- **A completion menu as you type** for:
  - commands, aliases and shell builtins
  - subcommands and flags for `git`, `npm`, `pnpm`, `yarn`, `bun`, `cargo`, `docker` and `brew`
  - files and folders (`cd` suggests folders only)
  - **git branches** for `checkout`, `switch`, `merge` and `rebase`
  - **package.json scripts** for `npm run` and similar
- <kbd>↑</kbd> / <kbd>↓</kbd> search your history by what you've already typed

### 🧱 Command blocks

Every command you run gets its own **block header**, so long output is easy to scan. **Failed commands are marked in red** and the exit code appears in the context bar.

### 🖥 Still a real terminal

`vim`, `htop`, `ssh`, `less` and password prompts all work normally. While a program is running, your keystrokes go straight to it, and the input editor comes back when the program finishes.

### 🌐 English and Монгол

Switch the interface language with the **EN / МН** button in the top-right corner. A Mac set to Mongolian starts in Mongolian.

---

## Keyboard shortcuts

| | Action | Keys |
|---|---|---|
| **Profiles** | New profile | <kbd>⌘</kbd><kbd>⇧</kbd><kbd>N</kbd> |
| | Switch profile | <kbd>⌥</kbd><kbd>⌘</kbd><kbd>1</kbd>–<kbd>9</kbd> · <kbd>⌥</kbd><kbd>⌘</kbd><kbd>↑</kbd>/<kbd>↓</kbd> · two-finger swipe |
| | Edit current profile | <kbd>⌘</kbd><kbd>,</kbd> |
| **Windows** | New window | <kbd>⌘</kbd><kbd>N</kbd> |
| | Close window | <kbd>⌘</kbd><kbd>⇧</kbd><kbd>W</kbd>, or <kbd>⌘</kbd><kbd>W</kbd> when no tabs are left |
| **Tabs** | New tab | <kbd>⌘</kbd><kbd>T</kbd> |
| | Close tab | <kbd>⌘</kbd><kbd>W</kbd> · middle-click |
| | Switch tab | <kbd>⌘</kbd><kbd>1</kbd>–<kbd>9</kbd> · <kbd>⌘</kbd><kbd>⇧</kbd><kbd>[</kbd>/<kbd>]</kbd> · <kbd>⌃</kbd><kbd>Tab</kbd> |
| | Rename tab | Double-click |
| **Splits** | Split right / down | <kbd>⌘</kbd><kbd>D</kbd> / <kbd>⌘</kbd><kbd>⇧</kbd><kbd>D</kbd> |
| | Move between panes | <kbd>⌘</kbd><kbd>[</kbd> / <kbd>⌘</kbd><kbd>]</kbd> |
| **Input** | Run command | <kbd>Enter</kbd> |
| | New line | <kbd>⇧</kbd><kbd>Enter</kbd> |
| | Completions | <kbd>Tab</kbd>, then <kbd>↑</kbd>/<kbd>↓</kbd> to choose and <kbd>Esc</kbd> to close |
| | Accept suggestion | <kbd>→</kbd> · <kbd>⌃</kbd><kbd>F</kbd> |
| | History | <kbd>↑</kbd> / <kbd>↓</kbd> · <kbd>⌃</kbd><kbd>R</kbd> |
| | Clear input | <kbd>⌃</kbd><kbd>C</kbd> |
| | Clear screen | <kbd>⌘</kbd><kbd>K</kbd> · <kbd>⌃</kbd><kbd>L</kbd> |

---

## Download

Get the latest **Usun-Terminal-…-universal.dmg** from [Releases](https://github.com/galto4ir/usun-terminal/releases/latest). It runs on Apple Silicon and Intel Macs.

Open the `.dmg` and drag **Usun Terminal** into **Applications**. The app isn't notarized by Apple yet, so the first time macOS won't open it: go to **System Settings → Privacy & Security** and click **Open Anyway**. You only need to do this once.

---

## Building from source

```bash
git clone https://github.com/galto4ir/usun-terminal.git
cd usun-terminal
```

**Requirements:** macOS, [Node.js](https://nodejs.org) 20+, [Rust](https://rustup.rs) and the Xcode Command Line Tools.

```bash
npm install
npm run tauri dev                       # run in development
npm run tauri build -- --bundles app    # build "Usun Terminal.app"
```

The built app is at `src-tauri/target/release/bundle/macos/Usun Terminal.app`. Copy it into `/Applications` and launch it from Spotlight or the Dock.

---

## How it works

```
┌──────────────────────── Usun Terminal.app ────────────────────────┐
│                                                                   │
│   UI (TypeScript + xterm.js)            Rust backend (Tauri 2)    │
│   ─────────────────────────             ─────────────────────     │
│   profiles · tabs · blocks   ◀──────▶   pseudo-terminals (PTY)    │
│   input editor · completions   IPC      files · git · history     │
│                                                │                  │
└────────────────────────────────────────────────┼──────────────────┘
                                                 ▼
                                   zsh + your ~/.zshrc
                                   + Usun shell integration
```

Usun starts `zsh` (or `bash`, chosen per profile) with a small integration layer that **loads your own dotfiles first**, then reports back to the app. Shells you start inside a tab, like `zsh`, `exec zsh` or `bash`, get the integration too:

| Signal | Used for |
|---|---|
| `OSC 133 A / C / D` | when a prompt appears, when a command starts and the exit code it finished with (blocks, input editor, red failures) |
| `OSC 1337 UsunCwd` | current folder (context bar, tab names, path completions) |
| `OSC 1337 UsunPath / UsunAliases` | command and alias completions |
| `OSC 1337 UsunHistfile` | history suggestions |

### Project layout

```
src/
  main.ts          profiles, sidebar, input editor, completion menu, shortcuts
  session.ts       one terminal session: xterm.js, PTY link, command blocks
  completion.ts    completion engine (commands, files, branches, scripts)
  specs.ts         command specs: add new commands here
  history.ts       zsh history suggestions
  i18n.ts          English / Mongolian strings
  about.ts         About window
src-tauri/
  src/pty.rs       pseudo-terminal sessions
  src/fsinfo.rs    files, PATH, git and history helpers
  src/shell.rs     installs the zsh integration
  shell/           the zsh and bash integration scripts
icon-src/          app icon source and master
```

### Adding completions for a command

Open `src/specs.ts` and add an entry:

```ts
kubectl: {
  description: "Kubernetes",
  subcommands: { get: "List resources", apply: "Apply a config", logs: "Show logs" },
  subOptions: { get: { "-n": "Namespace", "-o": "Output format" } },
  subArgs: { apply: "files" },
},
```

---

## Making a release

1. Change `version` in `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `package.json` (for example to `0.2.0`).
2. In `CHANGELOG.md`, rename `[Unreleased]` to `[0.2.0] - <date>` and start a new empty `[Unreleased]` above it.
3. Commit, then tag and push:
   ```bash
   git tag v0.2.0
   git push origin main v0.2.0
   ```
4. The **Release** workflow builds a universal `.dmg` and creates a **draft** release with that version's changelog as its notes. Check it on GitHub, then press **Publish release**.

To test a build without releasing, open **Actions → Release → Run workflow**. The `.dmg` appears under the run's **Artifacts**.

---

## Stress test

A built-in stress test opens 20 tabs, runs commands in all of them, prints 200,000 lines, opens and closes tabs rapidly, and builds 5 split tabs of 4 terminals. It measures each step and checks that no shells are left running. It uses a throwaway profile and never touches your saved tabs.

```bash
npm run tauri build -- --bundles app
USUN_STRESS=1 USUN_STRESS_OUT=/tmp/usun-stress.json \
  "src-tauri/target/release/bundle/macos/Usun Terminal.app/Contents/MacOS/usun-terminal"
cat /tmp/usun-stress.json
```

For each step the report gives its duration and `maxFrameGapMs`, the longest the UI froze. Under 50 ms feels smooth. The `checks` section compares the number of running shells with the expected number.

A scrolling test runs `scripts/fake-redraw.js`, which prints the way Claude Code does: synchronized frames, an input box redrawn in place, and full clear-and-reprint redraws. It checks that the output doesn't jump down while the box redraws, that a scrolled-up view stays on the same lines through redraws, and that the mouse wheel scrolls.

```bash
USUN_STRESS="scroll:$PWD/scripts/fake-redraw.js" USUN_STRESS_OUT=/tmp/usun-scroll.json \
  "src-tauri/target/release/bundle/macos/Usun Terminal.app/Contents/MacOS/usun-terminal"
```

---

## App icon

`icon-src/original.png` is the source artwork. To regenerate every icon size after changing it:

```bash
python3 icon-src/make_master.py icon-src/original.png icon-src/icon-1024.png   # 1024 master on Apple's grid
npx tauri icon icon-src/icon-1024.png                                          # PNG / ICO sizes

SET=icon-src/UsunTerminal.iconset; rm -rf $SET; mkdir $SET                      # macOS .icns
for s in 16 32 128 256 512; do
  sips -z $s $s icon-src/icon-1024.png --out $SET/icon_${s}x${s}.png
  d=$((s*2)); sips -z $d $d icon-src/icon-1024.png --out $SET/icon_${s}x${s}@2x.png
done
iconutil -c icns $SET -o src-tauri/icons/icon.icns
sips -z 512 512 icon-src/icon-1024.png --out public/app-icon.png               # About window
```

---

## Roadmap

- [x] Split panes inside a tab
- [x] Drag tabs between profiles
- [x] Multiple windows
- [x] Clickable links and file paths, with a Markdown reading panel
- [x] Reorder profiles by dragging, resizable sidebar
- [ ] Quick switcher (<kbd>⌘</kbd><kbd>P</kbd>) for profiles and tabs
- [ ] Themes and font settings
- [ ] Command descriptions in Mongolian
- [x] bash support
- [ ] fish support
- [ ] Signed and notarized releases

See [CHANGELOG.md](CHANGELOG.md) for what changed in each version.

---

## Contributing

Usun is open source, and help is welcome: bug reports, ideas, completions for more commands, Mongolian translations and code.

- Found a bug or have an idea? [Open an issue](https://github.com/galto4ir/usun-terminal/issues/new/choose).
- Want to send a fix? Read [CONTRIBUTING.md](CONTRIBUTING.md) first. It explains the setup, the checks and the house rules every change has to keep.
- Found a security problem? Please report it privately, as described in [SECURITY.md](SECURITY.md).

Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

---

## License

The code is open source under the [MIT License](LICENSE). Use it, learn from it and build on it.

The **Usun name and icons are not included** in the MIT License. They belong to the Usun brand. If you publish a fork, please give it your own name and icon. See [TRADEMARKS.md](TRADEMARKS.md).

---

## The Usun family

Usun Terminal is the first app in the **Usun** family. **Usun Browser** is next, with the same design and the same profiles.

---

<div align="center">

*Named after my daughter, Usun. Built with care, like everything that carries her name.*

**Usun Terminal** · Made by GaltOchir Davaa · [Website](https://galto4ir.dev/projects/usun-terminal)

Built with [Tauri](https://tauri.app) and [xterm.js](https://xtermjs.org).

Code: [MIT License](LICENSE) · Name and icon: © 2026 GaltOchir Davaa, see [TRADEMARKS.md](TRADEMARKS.md)

</div>
