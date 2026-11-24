import { Terminal, type IMarker } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { WebglAddon } from "@xterm/addon-webgl";
import { Channel, invoke } from "@tauri-apps/api/core";
import { basename, prettyPath } from "./util";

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
}

function formatDuration(ms: number) {
  if (ms < 1000) return `${(ms / 1000).toFixed(3)}s`;
  if (ms < 60000) return `${(ms / 1000).toFixed(2)}s`;
  const m = Math.floor(ms / 60000);
  return `${m}m ${Math.round((ms % 60000) / 1000)}s`;
}

/** Renderer counters, read by the stress test. */
export const renderStats = { webglLoaded: 0, webglFailed: 0, webglLost: 0 };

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
      fontSize: 13,
      lineHeight: 1.3,
      cursorBlink: true,
      cursorInactiveStyle: "none",
      scrollback: 10000,
      allowProposedApi: true,
      macOptionIsMeta: false,
      theme: THEME,
    });
    this.term.loadAddon(this.fit);
    this.term.open(this.inner);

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
    const b = this.term.buffer.active;
    const rows = this.term.rows;
    // Screen is full (or a full-screen app is open): nothing to shift, no layout reads.
    if (b.type !== "normal" || b.baseY > 0) {
      if (this.inner.style.transform) this.inner.style.transform = "";
      return;
    }
    let used = rows;
    {
      // When idle the cursor sits on the (empty) prompt line: don't count it.
      // Idle: the cursor sits on the empty prompt line, with the reserved
      // header line above it. Neither has content yet, so don't count them.
      used = this.state === "idle" ? Math.max(0, b.cursorY - 1) : b.cursorY + 1;
    }
    const screen = this.inner.querySelector<HTMLElement>(".xterm-screen");
    const cell = screen && rows ? screen.clientHeight / rows : 0;
    const offset = Math.max(0, rows - used) * cell;
    this.inner.style.transform = offset ? `translateY(${Math.round(offset)}px)` : "";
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
    const block: Block = { failed: false, el: null, meta: prettyPath(this.cwd), cwd: this.cwd, started: performance.now() };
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
