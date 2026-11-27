import type { ILink, ILinkProvider, Terminal } from "@xterm/xterm";
import { invoke } from "@tauri-apps/api/core";
import { getHome } from "./util";
import { t } from "./i18n";

/** What a click on terminal text opens. */
export type LinkTarget = { kind: "url"; url: string } | { kind: "file"; path: string; line?: number; isDir?: boolean };

export interface LinkActions {
  open(target: LinkTarget): void;
  reveal(path: string): void;
}

// ── Hover menu (Warp-style): "Open file [⌘ Click] | Show in Finder" ──

let tip: HTMLElement | null = null;
let hideTimer: number | undefined;

function tooltip(): HTMLElement {
  if (tip) return tip;
  tip = document.createElement("div");
  tip.className = "link-tip";
  tip.hidden = true;
  tip.addEventListener("mouseenter", () => clearTimeout(hideTimer));
  tip.addEventListener("mouseleave", hideTip);
  document.body.appendChild(tip);
  return tip;
}

function hideTip() {
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => tip && (tip.hidden = true), 180);
}

function showTip(e: MouseEvent, target: LinkTarget, actions: LinkActions) {
  clearTimeout(hideTimer);
  const el = tooltip();
  el.replaceChildren();
  const button = (label: string, hint: string | null, run: () => void) => {
    const b = document.createElement("button");
    b.textContent = label;
    if (hint) {
      const k = document.createElement("span");
      k.className = "key";
      k.textContent = hint;
      b.append(" ", k);
    }
    b.addEventListener("mousedown", (ev) => ev.preventDefault());
    b.addEventListener("click", () => {
      el.hidden = true;
      run();
    });
    el.appendChild(b);
  };
  const openLabel =
    target.kind === "url" ? t("linkOpen") : target.isDir ? t("linkOpenFolder") : t("linkOpenFile");
  button(openLabel, t("linkClick"), () => actions.open(target));
  if (target.kind === "file") {
    const sep = document.createElement("span");
    sep.className = "sep";
    el.appendChild(sep);
    button(t("linkReveal"), null, () => actions.reveal(target.path));
  }
  el.hidden = false;
  // Just above the pointer, kept inside the window.
  const r = el.getBoundingClientRect();
  const x = Math.min(Math.max(8, e.clientX - r.width / 2), window.innerWidth - r.width - 8);
  const y = e.clientY - r.height - 14 < 8 ? e.clientY + 18 : e.clientY - r.height - 14;
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
}

function makeLink(range: ILink["range"], text: string, target: LinkTarget, actions: LinkActions): ILink {
  return {
    range,
    text,
    decorations: { underline: true, pointerCursor: true },
    // A click opens it (⌘-click too). Dragging to select text doesn't count as a click.
    activate: () => {
      if (tip) tip.hidden = true;
      actions.open(target);
    },
    hover: (e) => showTip(e, target, actions),
    leave: hideTip,
  };
}

const URL_RE = /\b(?:https?:\/\/|mailto:)[^\s<>"'`]+/g;
// Absolute (/a/b), home (~/a), dot (./a, ../a) paths, or relative paths that contain a
// slash or end in an extension (src/main.ts, README.md). Optional :line(:col) suffix.
// Only paths that exist on disk become links, so loose matching here is fine.
const PATH_RE = /(?:~|\.{1,2})?\/[^\s<>"'`|;,()[\]{}:]+|[\w@+-][\w@.+-]*(?:\/[\w@.+-]+)+\/?|[\w@+-][\w@.+-]*\.[A-Za-z0-9]{1,10}\b/g;

/** Trailing characters that are usually punctuation around a link, not part of it. */
function trimTrailing(s: string): string {
  let out = s.replace(/[.,;:!?'"]+$/, "");
  // Drop an unbalanced closing bracket: "(see https://x.y/z)".
  while (/[)\]]$/.test(out)) {
    const open = out.endsWith(")") ? "(" : "[";
    const close = out.slice(-1);
    if (out.split(open).length >= out.split(close).length) break;
    out = out.slice(0, -1);
  }
  return out;
}

/** Make a path absolute against the terminal's working directory. */
export function resolvePath(p: string, cwd: string): string {
  if (p.startsWith("~/") || p === "~") return getHome() + p.slice(1);
  if (p.startsWith("/")) return p;
  const parts = (cwd || getHome()).split("/");
  for (const seg of p.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.length > 1 && parts.pop();
    else parts.push(seg);
  }
  return parts.join("/") || "/";
}

/** Existence lookups are cached briefly so hovering doesn't hit the disk every move. */
const existsCache = new Map<string, { at: number; kind: string | null }>();
async function pathKind(path: string): Promise<string | null> {
  const hit = existsCache.get(path);
  if (hit && Date.now() - hit.at < 3000) return hit.kind;
  const kind = await invoke<string | null>("path_kind", { path }).catch(() => null);
  if (existsCache.size > 500) existsCache.clear();
  existsCache.set(path, { at: Date.now(), kind });
  return kind;
}

/**
 * Underlines links and existing file paths in terminal output; a click opens them.
 * `cwd` is read at hover time so relative paths resolve against the shell's folder.
 */
export function linkProvider(term: Terminal, cwd: () => string, actions: LinkActions): ILinkProvider {
  return {
    provideLinks(y, callback) {
      const line = term.buffer.active.getLine(y - 1);
      if (!line) return callback(undefined);
      // Text of the row, with the column each character starts at (wide chars take 2 cells).
      let text = "";
      const cols: number[] = [];
      for (let x = 0; x < line.length; x++) {
        const cell = line.getCell(x);
        if (!cell || cell.getWidth() === 0) continue;
        const ch = cell.getChars() || " ";
        for (let i = 0; i < ch.length; i++) cols.push(x);
        text += ch;
      }
      cols.push(line.length);
      if (!text.trim()) return callback(undefined);

      const range = (start: number, len: number) => ({
        start: { x: cols[start] + 1, y },
        end: { x: cols[start + len - 1] + 1, y },
      });
      const links: ILink[] = [];
      const taken: [number, number][] = [];

      for (const m of text.matchAll(URL_RE)) {
        const url = trimTrailing(m[0]);
        taken.push([m.index!, m.index! + url.length]);
        links.push(makeLink(range(m.index!, url.length), url, { kind: "url", url }, actions));
      }

      const candidates: { start: number; raw: string; path: string; line?: number }[] = [];
      for (const m of text.matchAll(PATH_RE)) {
        const start = m.index!;
        if (taken.some(([a, b]) => start < b && start + m[0].length > a)) continue;
        let raw = trimTrailing(m[0]);
        // Include a ":12" or ":12:5" line suffix that follows the path.
        const after = /^:(\d+)(?::\d+)?/.exec(text.slice(start + raw.length));
        const lineNo = after ? Number(after[1]) : undefined;
        if (after) raw += after[0];
        const bare = after ? raw.slice(0, -after[0].length) : raw;
        if (bare.length < 2 || /^\.+$/.test(bare)) continue;
        candidates.push({ start, raw, path: resolvePath(bare, cwd()), line: lineNo });
      }
      if (!candidates.length) return callback(links.length ? links : undefined);

      // Only paths that exist become links.
      Promise.all(candidates.map((c) => pathKind(c.path))).then((kinds) => {
        candidates.forEach((c, i) => {
          if (!kinds[i]) return;
          const target: LinkTarget = { kind: "file", path: c.path, line: c.line, isDir: kinds[i] === "dir" };
          links.push(makeLink(range(c.start, c.raw.length), c.raw, target, actions));
        });
        callback(links.length ? links : undefined);
      });
    },
  };
}
