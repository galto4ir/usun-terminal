# Changelog

All notable changes to Usun Terminal are recorded here.
The format follows [Keep a Changelog](https://keepachangelog.com), and versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

## [0.2.1] - 2026-12-08

### Changed
- A designed install window. Opening the `.dmg` now shows a dark starry window with a glowing planet horizon that matches the app icon, the title **Drag to Applications to install**, a dotted arrow from Usun Terminal to Applications, and the line *no accounts · no telemetry · just your shell*. The window is sized to fit (660 × 400 below the title bar) instead of opening large and empty, Usun Terminal sits on the left and Applications on the right, and the image is sharp on Retina screens. Finder always draws the icon names in black on a custom background, so each name sits on a light label to stay readable. The design's source is in `icon-src/dmg/` (edit `background.html`, then run `render.sh`).

## [0.2.0] - 2026-12-08

### Added
- Download Usun Terminal as a `.dmg` from GitHub Releases. Pushing a version tag such as `v0.2.0` builds one universal `.dmg` for Apple Silicon and Intel Macs, with a SHA-256 checksum, and creates a draft release whose notes come from this changelog. The app is ad-hoc signed and not notarized yet, so macOS asks you to click **Open Anyway** the first time. The README explains how to download, install and make a release.
- Usun Terminal is ready to be an open-source project on GitHub. There's a contributing guide (`CONTRIBUTING.md`) with the setup, checks and house rules, plus a Code of Conduct, a security policy (`SECURITY.md`) with private reporting, issue forms for bugs and ideas, a pull request checklist, and Dependabot updates for npm, Cargo and GitHub Actions. Every push and pull request is built on macOS by CI (TypeScript, Vite, `cargo check` and `clippy`). The README gained a Contributing section, CI and license badges and `git clone` steps. The project website is now https://galto4ir.dev/projects/usun-terminal: it is the homepage in `package.json`, `Cargo.toml` and the app's bundle info, linked from the README, and the link in the About window.
- Every window's tabs are saved now, not only the first window's. Quit with **⌘Q** and open Usun again: all your windows come back, each with its tabs, folders, splits and the profile it was showing. Windows still share the same profiles, so a profile added or edited in one window shows up in the others. Closing a window yourself (red button, **⇧⌘W**) forgets its tabs, except the last window open, which comes back next time. Tabs are kept in `windows.json` in the app's data folder and written as they change, so quitting can't lose them.
- Zoom the whole window like Warp with **⌃+** / **⌃−** or **⌘+** / **⌘−**, and reset it with **⌃0** or **⌘0**. Everything scales together: the sidebar, tabs, profile bar, typing box, completion menu and terminal text. Each step changes the size by about 8% (62%–246%). The zoom applies to every window and is remembered.
- Usun asks before stopping a running program. If a tab is still running something, like `npm run dev`, `ssh` or `claude`, closing it shows **Close this tab?** with the command and **Cancel / Close** buttons. Enter closes, Esc cancels. The same prompt appears for **⌘W**, the tab's ✕ and menu, middle-click, closing the window (red button or **⇧⌘W**), deleting a profile, and **⌘Q** (which counts programs in every window). Tabs sitting at a prompt, including a nested `bash` or `zsh`, close right away as before.
- A scrolling test for the stress-test mode (`USUN_STRESS=scroll:…`, see README). It checks that a Claude-style redrawing box stays at the bottom after every frame, and that a scrolled-up view stays put through full redraws. On the old version that view was thrown to the top on all 46 checks.
- A `probe:` stress-test mode (`USUN_STRESS=probe:claude`) that runs a real program in a tab and records the layout (rows, cursor, anchor offset, screen text), for debugging how programs like Claude Code are shown.
- Drag a profile's emoji left or right in the bottom bar to reorder profiles. The others slide aside to make room, and **⌥⌘1–9** follow the new order.
- Right-click a profile icon for **Edit profile…** and **Delete profile**. Delete asks for a second click and says how many tabs it will close. (Before, right-click showed the web view's Reload / Inspect Element menu.)
- Right-click a sidebar tab for **Rename** and **Close tab**.
- Drag the sidebar's right edge to resize it (180–420 px). The width is remembered; double-click the edge to reset it. On hover the edge shows only a thin, faint line.
- With many profiles, the profile icons scroll sideways with the mouse wheel or a swipe, and the current profile is kept in view.
- Clickable links in terminal output, like Warp's. Hover over a web address or file path to underline it and show a small menu: **Open link / Open file / Open folder [Click]** and, for files, **Show in Finder**. Click the link to open it, for example `http://localhost:3000` from `yarn dev`. Dragging still selects text.
  - Web links (`https://`, `http://localhost:…`, `mailto:`) open in your default browser.
  - Markdown files (`.md`, `.markdown`, `.mdx`, …) open in a reading panel on the left of the terminal.
  - Other files open in their default app, and folders open in Finder.
- A file path becomes a link only if it exists. Relative paths are resolved from the shell's current folder, and a `:line` suffix such as `README.md:42` is included in the link.
- Hyperlinks that programs print with OSC 8 (for example `ls --hyperlink`) open the same way.
- The Markdown panel has a **Rendered / Raw** switch. Raw view shows line numbers and tints headings, lists, quotes and code. A path with `:line` opens on that line in Raw view.
- The panel header has Warp-style **⋮** and **✕** buttons. The ⋮ menu has Reload, Open in default app and Show in Finder, and a back arrow appears after you follow a link to another Markdown file.
- Drag the panel's edge to resize it; the width and the Rendered/Raw choice are remembered. Links inside the file work: `#section` links scroll, links to other `.md` files open in the panel, and web links open in the browser.
- Raw HTML in a Markdown file is shown as text and never runs. Only `https://` images load.

### Fixed
- The project builds with TypeScript 6+ and Vite 8 as well as the current versions. TypeScript now finds types for the app's CSS imports (`src/vite-env.d.ts`), and `vite.config.ts` no longer uses `__dirname`. Dependabot now groups only minor and patch updates, so each major upgrade comes as its own pull request and can't block the small ones.
- The folder name above a command no longer prints over the command itself. Sometimes, for example after starting `claude`, the command ends up on the header line. The folder and time then move to the right end of that line.
- The completion menu no longer has command-block headers (the folder and time line, like `~/project (0.01s)`) drawn on top of it. The terminal output area now keeps its layers to itself, so pop-ups above the typing box always cover it.
- Shells no longer inherit Claude Code's session markers (`CLAUDECODE`, `CLAUDE_CODE_CHILD_SESSION`, …) when Usun was started from a Claude Code session. Before, `claude` in such a shell said "Transcript saving is off — inherited CLAUDE_CODE_CHILD_SESSION marker".
- Programs that park the cursor inside their UI (like Claude Code's trust prompt) no longer have their last lines cut off at the bottom of the terminal.
- Scrolling while Claude Code (or another program that redraws itself) is running:
  - Output no longer shakes. Frames a program draws with synchronized output (`ESC[?2026h`) are now painted only once they're complete, and the output stays glued to the bottom of the pane, like Warp's.
  - When a program clears and reprints the whole screen (`ESC[2J ESC[3J`), and you had scrolled up to read, you stay on the same lines instead of being thrown elsewhere in the output.
  - Scrolling uses xterm.js 6's new scroll handling, with a slimmer scrollbar.

### Changed
- The README's **Principles** section is rewritten in a more personal, joking tone: Usun is made for me first. It says there are no AI features today; if any are added later, they'll be opt-in and use your own API key.
- The profile switch animation is a little slower (380 ms, was 240 ms) and eases out more softly.
- Switching profiles no longer wraps around. Swiping or pressing **⌥⌘↑/↓** stops at the first and last profile; a swipe past the end stretches a little and springs back.
- The profile bar at the bottom of the sidebar is Arc-style: small icons all the same size, the current profile in full color on a faint highlight tinted with its color, and the others grey. The **+** is a clean icon pinned to the right.
- **+** now creates a profile and switches to it right away, with an icon and color no other profile uses, instead of opening the edit window. Double-clicking a profile icon no longer opens it either. Edit a profile with **⋯** at the top of the sidebar or **⌘,**.
- Sidebar tabs show a Warp-style **⋮ ✕** pill on their top-right corner on hover, instead of a plain ×. The pill and its ⋮ menu (Rename, Close tab) are tinted with the profile's color.
- While a program is running, the command line at the bottom is hidden and the program gets the whole pane, like Warp. It comes back when the program exits.
- Updated xterm.js from 5.5 to 6.0 (`@xterm/addon-fit` 0.11, `@xterm/addon-webgl` 0.19).

## [0.1.0] - 2026-11-24

The first version of Usun Terminal.

### Added

#### App
- A native macOS app built with Tauri 2 (Rust) and xterm.js. It is about 12 MB.
- An app icon made from a 1024 × 1024 master on Apple's icon grid, with a full set of `.icns` sizes.
- An About window in the style of Dia's. It shows the version and build date, the Tauri version, a copyright line, the MIT License, a link to galto4ir.dev and the dedication: *Named after my daughter, Usun.*
- English and Mongolian (Монгол) interface. Switch with **EN / МН** in the top-right corner. A Mac set to Mongolian starts in Mongolian.
- **⌘N** opens a new window on the current profile, and each window has its own tabs. Only the main window saves tabs, but profile changes sync between windows.

#### Profiles (Arc-style)
- A sidebar with the current profile's tabs in a vertical list. Profile icons sit at the bottom.
- Switch profiles with a click, a two-finger swipe, **⌥⌘1–9** or **⌥⌘↑/↓**. The tab list slides in the direction you move.
- Swiping wraps around: after the last profile comes the first.
- During a swipe the list follows your fingers and pushes back the further you drag. A short swipe springs back.
- Each profile has its own icon, color, start folder, environment variables and shell (zsh or bash). The sidebar takes on the profile's color.
- Sessions keep running in the background while you're on another profile.
- Profiles and their tabs are saved locally and come back when you restart the app.

#### Input editor (Warp-style)
- A real text box for commands at the bottom of the terminal. **⇧Enter** adds a new line.
- A context bar shows the profile, current folder, git branch and last exit code.
- Grey suggestions from your history appear as you type. Accept them with **→** or **⌃F**.
- A completion menu covers commands, aliases, builtins, files and folders, git branches and `package.json` scripts. It also covers subcommands and flags for `git`, `npm`, `pnpm`, `yarn`, `bun`, `cargo`, `docker` and `brew`.
- **↑ / ↓** and **⌃R** search your history.

#### Command blocks
- Each command gets its own block. The folder and run time (for example `~/code (0.042s)`) appear in grey above the command, which is shown in bold.
- Failed commands are marked in red.
- Output sits at the bottom of the pane, like Warp's.

#### Tabs
- Each tab shows the icon and title of the program running in it, such as vim, ssh, node or python.
- Double-click a tab to rename it. Middle-click closes it.
- **⌘W** closes the focused tab or pane. With no tabs left, **⌘W** closes the window. **⌘⇧W** always closes the window.

#### Split view (Arc-style)
- **⌘D** splits right and **⌘⇧D** splits down. **⌘[ / ⌘]** move between panes.
- Each pane has its own command line. Panes without focus show a preview of what you're typing.
- Three layouts: side by side, stacked and a 2 × 2 grid.
- Drag dividers to resize panes.
- Drag and drop tabs to:
  - reorder them
  - combine two tabs into a split
  - split a tab out of a split view
  - move a tab to another profile
- A split shows in the sidebar as a compact card with layout buttons, **⧉ separate** and **× close**.

#### Shells
- zsh integration that loads your own dotfiles first.
- bash integration that also works with macOS's built-in bash 3.2.
- Nested shells keep the integration. That covers `zsh`, `exec zsh` and `bash` run inside a tab.
- Programs like `vim`, `htop`, `ssh`, `less` and password prompts work normally.

#### Stress test
- A built-in stress test that runs with `USUN_STRESS=1`. It:
  - opens 20 tabs
  - runs commands in every tab
  - prints 200,000 lines
  - opens and closes tabs rapidly
  - builds 5 split tabs of 4 terminals each
  - opens and closes 3 extra windows
- It checks that no shells are left running and writes a JSON report.

#### Project
- README with sections on why Usun exists, its principles, features, shortcuts, how it works and the roadmap.
- MIT License for the code. The Usun name and icons are excluded; see `TRADEMARKS.md`.

### Fixed
- The icon and color pickers didn't respond to clicks. The buttons sat inside a `<label>`, and WebKit kept re-clicking the first one.
- A "Warp would like to access data" prompt appeared because the development build ran as a child of Warp. Installing a real `.app` fixed it.
- Closing tabs was laggy. Terminals are now cleaned up after the tab disappears, and shells are stopped in the background.
- Heavy output froze the UI for up to 14.5 s. Output anchoring is now throttled to one update per frame, and the worst freeze is now about 0.2 s.
- A shell kept running if its tab closed before the shell finished starting.
- GPU (WebGL) contexts ran out with many tabs. They're now kept only for visible terminals.
- Running `zsh` inside a tab lost the integration.
- Extra windows also ran the stress test.
- Fast profile swiping stacked several sliding lists on top of each other, and each slide jumped back to the edge before starting.
- When a profile switch wrapped from the last profile to the first, the list slid in the wrong direction.

### Performance
These numbers are from the built-in stress test on a release build.

| Step | Result |
|---|---|
| Open 20 tabs | ~0.4 s |
| Close a tab | ~1.1 ms |
| Print 200,000 lines | worst UI freeze ~0.2 s |
| Whole stress run | ~20–23 s, all checks pass |

### Known issues
- An occasional hang was seen twice during stress runs: once while waiting for a new shell's prompt and once at exit. It didn't happen again in 14 more runs. The cause isn't known yet, and the stress test now records extra details to help find it.
- fish is not supported yet.
- Command descriptions in completions are only in English.

[Unreleased]: https://github.com/galto4ir/usun-terminal/compare/v0.2.1...HEAD
[0.2.1]: https://github.com/galto4ir/usun-terminal/compare/v0.2.0...v0.2.1
[0.2.0]: https://github.com/galto4ir/usun-terminal/releases/tag/v0.2.0
[0.1.0]: #010---2026-11-24
