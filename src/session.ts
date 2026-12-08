import { Terminal, type IMarker } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Channel, invoke } from "@tauri-apps/api/core";
import { basename, prettyPath } from "./util";
import { linkProvider, type LinkTarget } from "./links";

/**
 * starting: shell is loading, no prompt seen yet
 * idle:     shell is at a prompt; the input editor is active
 * running:  a command is running; keystrokes go straight to the program
 * raw:      no shell integration detected; behaves like a plain terminal
 */
export type SessionState = "starting" | "idle" | "running" | "raw";

type PtyEvent = { type: "data"; data: string } | { type: "exit"; code: number | null };

export interface SessionHooks {
  onChange(s: TerminalSession): void;
  onExit(s: TerminalSession): void;
  onShellInfo(key: string, value: string): void;
  /** The user clicked into this pane. */
  onFocus(s: TerminalSession): void;
  /** A link or file path in the output was clicked. */
  onLink(s: TerminalSession, target: LinkTarget): void;
  /** "Show in Finder" from a link's hover menu. */
  onReveal(path: string): void;
}

/** Position inside the terminal area, as fractions (0–1). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Block {
  failed: boolean;
  el: HTMLElement | null;
  /** "~/folder (0.04s)" shown on the right of the block header. */
  meta: string;
  cwd: string;
  started: number;
  /** The header line (normally left empty by the shell for the meta). */
  marker: IMarker;
}

function formatDuration(ms: number) {
  if (ms < 1000) return `${(ms / 1000).toFixed(3)}s`;
  if (ms < 60000) return `${(ms / 1000).toFixed(2)}s`;
  const m = Math.floor(ms / 60000);
  return `${m}m ${Math.round((ms % 60000) / 1000)}s`;
}

/** Renderer counters, read by the stress test. */
export const renderStats = { webglLoaded: 0, webglFailed: 0, webglLost: 0 };

/** Zoom level as a terminal text size in pt (⌘+ / ⌘− / ⌘0); the whole window scales by size / FONT_DEFAULT. */
export const FONT_DEFAULT = 13;
export const FONT_MIN = 8;
export const FONT_MAX = 32;
const FONT_KEY = "usun.fontSize";
const clampFont = (n: number) => Math.min(FONT_MAX, Math.max(FONT_MIN, Math.round(n)));
export function savedFontSize(): number {
  const n = Number(localStorage.getItem(FONT_KEY));
  return n ? clampFont(n) : FONT_DEFAULT;
}
export function storeFontSize(n: number): number {
  n = clampFont(n);
  if (n === FONT_DEFAULT) localStorage.removeItem(FONT_KEY);
  else localStorage.setItem(FONT_KEY, String(n));
  return n;
}

export const THEME = {
  background: "#0e0f13",
  foreground: "#d9dce5",
  cursor: "#f5a524",
  cursorAccent: "#0e0f13",
  selectionBackground: "#3b4256",
  black: "#1d1f26",
  red: "#ff6b6b",
  green: "#7bd88f",
  yellow: "#f5c451",
  blue: "#6aa8ff",
  magenta: "#c79bff",
  cyan: "#5ed4e6",
  white: "#d9dce5",
  brightBlack: "#5d6273",
  brightRed: "#ff8787",
  brightGreen: "#98e6a8",
  brightYellow: "#ffd97a",
  brightBlue: "#8dbcff",
  brightMagenta: "#d8b6ff",
  brightCyan: "#86e3f0",
  brightWhite: "#ffffff",
  scrollbarSliderBackground: "rgba(255, 255, 255, 0.12)",
  scrollbarSliderHoverBackground: "rgba(255, 255, 255, 0.2)",
  scrollbarSliderActiveBackground: "rgba(255, 255, 255, 0.28)",
};

export class TerminalSession {
  /** The pane (positioned in the terminal area). */
  readonly el: HTMLElement;
  /** Clips the terminal output area. */
  private clip: HTMLElement;
  /** Holds xterm; shifted down to anchor output at the bottom. */
  private inner: HTMLElement;
  /** Bottom of the pane: this terminal's command line (live editor or preview). */
  readonly footer: HTMLElement;
  readonly term: Terminal;
  private fit = new FitAddon();
  private ptyId: number | null = null;
  private ro: ResizeObserver;
  private promptMarker: IMarker | null = null;
  private block: Block | null = null;
  private rawTimer: number | undefined;
  private disposed = false;
  /** GPU renderer; only kept while the terminal is visible (WebKit allows ~16 contexts). */
  private gl: WebglAddon | null = null;
  private glTimer: number | undefined;
  private anchorQueued = false;
  /** Bottom-anchor offset (px) currently applied. */
  private anchorOffset = 0;
  /** Absolute buffer line where the running command's output starts. */
  private outputStart = 0;
  /** Set when a program wiped the scrollback while the user was scrolled up. */
  private keepView: { top: number; until: number } | null = null;

  state: SessionState = "starting";
  cwd = "";
  gitBranch: string | null = null;
  runningCommand: string | null = null;
  lastExit: number | null = null;
  customTitle: string | null = null;
  /** Shell at the prompt right now ("zsh", "bash"), as reported by the integration. */
  shellName = "zsh";
  /** Title the running program set for itself (OSC 0/2), e.g. Claude Code's status. */
  programTitle: string | null = null;
  draft = "";

  constructor(parent: HTMLElement, private hooks: SessionHooks) {
    this.el = document.createElement("div");
    this.el.className = "term-view";
    this.clip = document.createElement("div");
    this.clip.className = "term-clip";
    this.inner = document.createElement("div");
    this.inner.className = "term-inner";
    this.clip.appendChild(this.inner);
    this.footer = document.createElement("div");
    this.footer.className = "pane-footer";
    this.el.append(this.clip, this.footer);
    parent.appendChild(this.el);
    this.el.addEventListener("mousedown", () => this.hooks.onFocus(this), true);
    this.setRect({ x: 0, y: 0, w: 1, h: 1 });

    this.term = new Terminal({
      fontFamily: '"SF Mono", "JetBrains Mono", Menlo, Monaco, monospace',
      fontSize: FONT_DEFAULT,
      lineHeight: 1.3,
      cursorBlink: true,
      cursorInactiveStyle: "none",
      scrollback: 10000,
      allowProposedApi: true,
      macOptionIsMeta: false,
      theme: THEME,
      // OSC 8 hyperlinks that programs print (ls --hyperlink, gcc, etc.).
      linkHandler: {
        allowNonHttpProtocols: true,
        activate: (_e, uri) => {
          if (uri.startsWith("file://")) {
            const path = decodeURIComponent(uri.replace(/^file:\/\/[^/]*/, ""));
            this.hooks.onLink(this, { kind: "file", path });
          } else this.hooks.onLink(this, { kind: "url", url: uri });
        },
      },
    });
    this.term.loadAddon(this.fit);
    this.term.open(this.inner);
    this.term.registerLinkProvider(linkProvider(this.term, () => this.cwd, {
        open: (t) => this.hooks.onLink(this, t),
        reveal: (p) => this.hooks.onReveal(p),
      }));

    this.term.parser.registerOscHandler(133, (data) => {
      const [kind, arg] = data.split(";");
      if (kind === "A") this.onPrompt();
      else if (kind === "C") this.onCommandStart();
      else if (kind === "D") this.onCommandEnd(arg);
      return true;
    });
    this.term.parser.registerOscHandler(1337, (data) => {
      const m = /^Usun(\w+)=([\s\S]*)$/.exec(data);
      if (!m) return false;
      const [, key, value] = m;
      if (key === "Shell") {
        this.shellName = value;
      } else if (key === "Cwd") {
        if (value !== this.cwd) {
          this.cwd = value;
          this.refreshGit();
          this.changed();
        }
      } else {
        this.hooks.onShellInfo(key, value);
      }
      return true;
    });

    // Full-screen redraws (Claude Code and other Ink apps send ESC[2J ESC[3J ESC[H)
    // throw away the scrollback and print it all again. If the user had scrolled up
    // to read, put them back on the same lines instead of wherever xterm lands.
    this.term.parser.registerCsiHandler({ final: "J" }, (params) => {
      if (params[0] !== 3) return false;
      const b = this.term.buffer.active;
      if (b.type === "normal" && b.viewportY < b.baseY) {
        // The program reprints its own output from the top, so the line the user was
        // on moves up by however much came before that output.
        const top = Math.max(0, b.viewportY - (this.state === "running" ? this.outputStart : 0));
        this.keepView = { top, until: performance.now() + 400 };
      }
      this.outputStart = 0;
      return false; // let xterm clear as usual
    });
    this.term.onWriteParsed(() => {
      const k = this.keepView;
      if (!k) return;
      if (performance.now() > k.until) this.keepView = null;
      // The reprint can arrive in several chunks: keep re-applying until it's long enough.
      else if (this.term.buffer.active.viewportY !== Math.min(k.top, this.term.buffer.active.baseY))
        this.term.scrollToLine(k.top);
    });

    this.term.onData((d) => {
      if (this.state !== "idle") this.write(d);
    });
    this.term.onResize(({ cols, rows }) => {
      if (this.ptyId != null) invoke("pty_resize", { id: this.ptyId, cols, rows }).catch(() => {});
      this.scheduleAnchor();
    });
    this.term.onWriteParsed(() => this.scheduleAnchor());
    this.term.onTitleChange((t) => {
      // Only programs' titles count; the shell's own titles (user@host:~) are ignored.
      if (this.state !== "running") return;
      const title = t.trim();
      if (title && title !== this.programTitle) {
        this.programTitle = title;
        this.changed();
      }
    });
    this.term.onScroll(() => this.scheduleAnchor());
    this.ro = new ResizeObserver(() => this.fitNow());
    this.ro.observe(this.clip);
  }

  get title(): string {
    if (this.customTitle) return this.customTitle;
    if (this.state === "running") {
      if (this.programTitle && this.programTitle !== this.runningCommand) return this.programTitle;
      if (this.runningCommand) return this.runningCommand;
    }
    return basename(this.cwd) || "zsh";
  }

  /** The main program of the running command: skips sudo, env vars, npx, etc. */
  get program(): string | null {
    if (this.state !== "running" || !this.runningCommand) return null;
    const words = this.runningCommand.trim().split(/\s+/);
    for (const w of words) {
      if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(w)) continue; // FOO=bar cmd
      if (["sudo", "env", "time", "nohup", "exec", "command", "npx", "bunx", "noglob"].includes(w)) continue;
      return w.split("/").pop() || w;
    }
    return null;
  }

  fitNow() {
    if (!this.el.offsetParent) return; // hidden tab
    try {
      this.fit.fit();
    } catch {
      /* not measurable yet */
    }
  }

  async start(cwd?: string, env?: Record<string, string>, shell?: string) {
    this.fitNow();
    const ch = new Channel<PtyEvent>();
    ch.onmessage = (ev) => {
      if (this.disposed) return;
      if (ev.type === "data") this.term.write(ev.data);
      else this.hooks.onExit(this);
    };
    const id = await invoke<number>("pty_spawn", {
      cols: this.term.cols,
      rows: this.term.rows,
      cwd: cwd || null,
      env: env ?? null,
      shell: shell ?? null,
      onEvent: ch,
    });
    if (this.disposed) {
      // The tab was closed while the shell was still starting.
      invoke("pty_kill", { id }).catch(() => {});
      return;
    }
    this.ptyId = id;
    this.rawTimer = window.setTimeout(() => {
      if (this.state === "starting") this.setState("raw");
    }, 6000);
  }

  write(data: string) {
    if (this.ptyId == null) return;
    invoke("pty_write", { id: this.ptyId, data }).catch(() => {});
  }

  /** Send a command from the input editor to the shell. */
  run(cmd: string) {
    if (this.state !== "idle") return;
    this.runningCommand = cmd.trim() || null;
    this.setState("running");
    if (!cmd.includes("\n")) this.write(cmd + "\r");
    // zsh: bracketed paste keeps a multi-line command together.
    else if (this.shellName === "zsh") this.write(`\x1b[200~${cmd}\x1b[201~\r`);
    // bash 3.2 has no bracketed paste: send the lines one after another.
    else this.write(cmd.replace(/\n/g, "\r") + "\r");
  }

  clear() {
    this.term.clear();
    if (this.state === "idle") this.promptMarker = this.term.registerMarker(0) ?? null;
  }

  show() {
    this.el.classList.add("active");
    clearTimeout(this.glTimer);
    this.enableGl();
    requestAnimationFrame(() => {
      this.fitNow();
      this.updateAnchor();
    });
  }

  /**
   * Keep the newest output right above the input, like Warp: while the
   * screen isn't full, shift the terminal down so empty rows sit off-screen.
   */
  private scheduleAnchor() {
    if (this.anchorQueued) return;
    this.anchorQueued = true;
    requestAnimationFrame(() => {
      this.anchorQueued = false;
      if (!this.disposed) this.updateAnchor();
    });
  }

  private updateAnchor() {
    // Mid-frame (synchronized output): the cursor is wherever the program left it
    // while drawing. Wait for the finished frame.
    if (this.term.modes.synchronizedOutputMode) return this.scheduleAnchorLater();
    const b = this.term.buffer.active;
    const rows = this.term.rows;
    // Screen is full (or a full-screen app is open): nothing to shift, no layout reads.
    if (b.type !== "normal" || b.baseY > 0) {
      this.setAnchor(0);
      return;
    }
    let used = rows;
    {
      // When idle the cursor sits on the (empty) prompt line: don't count it.
      // Idle: the cursor sits on the empty prompt line, with the reserved
      // header line above it. Neither has content yet, so don't count them.
      used = this.state === "idle" ? Math.max(0, b.cursorY - 1) : b.cursorY + 1;
    }
    // Programs like Claude Code park the cursor inside their UI (on the selected
    // option or the input), with more lines below it. Count down to the last line
    // that has text, or those lines get pushed off the bottom.
    if (this.state !== "idle") {
      for (let y = rows - 1; y >= used; y--) {
        if (b.getLine(b.baseY + y)?.translateToString(true)) {
          used = y + 1;
          break;
        }
      }
    }
    const screen = this.inner.querySelector<HTMLElement>(".xterm-screen");
    const cell = screen && rows ? screen.clientHeight / rows : 0;
    this.setAnchor(Math.round(Math.max(0, rows - used) * cell));
  }

  private setAnchor(offset: number) {
    if (offset === this.anchorOffset && (offset !== 0 || !this.inner.style.transform)) return;
    this.anchorOffset = offset;
    this.inner.style.transform = offset ? `translateY(${offset}px)` : "";
  }

  private anchorLater: number | undefined;
  private scheduleAnchorLater() {
    clearTimeout(this.anchorLater);
    this.anchorLater = window.setTimeout(() => this.scheduleAnchor(), 50);
  }

  setRect(r: Rect) {
    Object.assign(this.el.style, {
      left: `${r.x * 100}%`,
      top: `${r.y * 100}%`,
      width: `${r.w * 100}%`,
      height: `${r.h * 100}%`,
    });
  }

  /** Split view styling: dim panes that don't have focus. */
  setPaneState(split: boolean, focused: boolean) {
    this.el.classList.toggle("split", split);
    this.el.classList.toggle("focused", focused);
  }

  hide() {
    this.el.classList.remove("active");
    // Release the GPU context a little later (not on quick show/hide during setup).
    clearTimeout(this.glTimer);
    this.glTimer = window.setTimeout(() => this.disableGl(), 1500);
  }

  private enableGl() {
    if (this.gl || this.disposed) return;
    try {
      const gl = new WebglAddon();
      gl.onContextLoss(() => {
        renderStats.webglLost++;
        if (this.gl === gl) this.gl = null;
        gl.dispose();
      });
      this.term.loadAddon(gl);
      this.gl = gl;
      renderStats.webglLoaded++;
    } catch {
      renderStats.webglFailed++; // falls back to the DOM renderer
    }
  }

  private disableGl() {
    if (!this.gl || this.el.classList.contains("active")) return;
    const gl = this.gl;
    this.gl = null;
    gl.dispose();
  }

  focus() {
    this.term.focus();
  }

  /**
   * What closing this shell would stop: the running command (or program name),
   * or null when it's at a prompt.
   */
  async busy(): Promise<string | null> {
    if (this.ptyId == null || this.state === "idle" || this.state === "starting") return null;
    const name = await invoke<string | null>("pty_busy", { id: this.ptyId }).catch(() => null);
    if (!name) return null;
    return this.state === "running" && this.runningCommand ? this.runningCommand : name;
  }

  dispose() {
    this.disposed = true;
    clearTimeout(this.rawTimer);
    clearTimeout(this.glTimer);
    this.ro.disconnect();
    if (this.ptyId != null) invoke("pty_kill", { id: this.ptyId }).catch(() => {});
    this.ptyId = null;
    // Take it off screen right away; tearing down xterm (and its GPU renderer)
    // is slow, so do it after the UI has updated.
    this.el.remove();
    setTimeout(() => this.term.dispose(), 120);
  }

  private onPrompt() {
    clearTimeout(this.rawTimer);
    this.promptMarker = this.term.registerMarker(0) ?? null;
    this.runningCommand = null;
    this.programTitle = null;
    this.refreshGit();
    this.setState("idle");
  }

  /** The command line was accepted: turn the echoed command into a block header. */
  private onCommandStart() {
    const m = this.promptMarker;
    if (!m || m.isDisposed) return;
    const buf = this.term.buffer.active;
    const height = Math.max(1, buf.baseY + buf.cursorY - m.line);
    this.outputStart = buf.baseY + buf.cursorY;
    const block: Block = { failed: false, el: null, meta: prettyPath(this.cwd), cwd: this.cwd, started: performance.now(), marker: m };
    const deco = this.term.registerDecoration({ marker: m, x: 0, width: this.term.cols, height, layer: "top" });
    deco?.onRender((el) => {
      block.el = el;
      this.paintBlock(block);
    });
    this.block = block;
    if (this.state !== "running") this.setState("running");
  }

  private onCommandEnd(code: string | undefined) {
    const n = code === undefined ? null : Number(code);
    this.lastExit = Number.isFinite(n) ? n : null;
    if (this.block) {
      const b = this.block;
      b.failed = !!this.lastExit;
      b.meta = `${prettyPath(b.cwd)} (${formatDuration(performance.now() - b.started)})`;
      this.paintBlock(b);
      this.block = null;
    }
  }

  private paintBlock(b: Block) {
    const el = b.el;
    if (!el) return;
    el.classList.add("block-header");
    el.classList.toggle("failed", b.failed);
    // The shell leaves the header line empty, but a program that redraws the
    // screen can pull the command up onto it. Then put the meta on the right
    // so it doesn't print over the command.
    const line = b.marker.isDisposed ? undefined : this.term.buffer.active.getLine(b.marker.line);
    el.classList.toggle("inline", !!line?.translateToString(true).trim());
    let meta = el.querySelector<HTMLElement>(".block-meta");
    if (!meta) {
      meta = document.createElement("span");
      meta.className = "block-meta";
      el.appendChild(meta);
    }
    meta.textContent = b.meta;
  }

  private refreshGit() {
    if (!this.cwd) return;
    invoke<string | null>("git_branch", { cwd: this.cwd })
      .then((b) => {
        if (b !== this.gitBranch) {
          this.gitBranch = b;
          this.changed();
        }
      })
      .catch(() => {});
  }

  private setState(s: SessionState) {
    this.state = s;
    this.scheduleAnchor();
    this.changed();
  }

  private changed() {
    this.hooks.onChange(this);
  }
}
