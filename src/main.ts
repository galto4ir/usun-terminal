import "@xterm/xterm/css/xterm.css";
import "./styles.css";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { TerminalSession, FONT_DEFAULT, savedFontSize, storeFontSize, type SessionState } from "./session";
import { complete, setAliases, setShellPath, type CompletionResult, type Kind, type Suggestion } from "./completion";
import { history } from "./history";
import { basename, el, getHome, prettyPath, setHome } from "./util";
import { applyStatic, getLang, setLang, t } from "./i18n";
import { runStress } from "./stress";
import { MarkdownPanel, isMarkdown } from "./mdpanel";
import type { LinkTarget } from "./links";
import { ICON_CLOSE, ICON_MORE, ICON_PLUS } from "./icons";
import { ask, isAsking } from "./ask";

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const spaceTitle = $("space-title");
const spaceIcons = $("space-icons");
const tabsViewport = $("tabs-viewport");
const titleEl = $("title");
const tabList = $("tab-list");
const terminals = $("terminals");
const emptyEl = $("empty");
const inputPanel = $("input-panel");
const input = $<HTMLTextAreaElement>("input");
const ghost = $("ghost");
const ghostTyped = ghost.querySelector(".typed") as HTMLElement;
const ghostHint = ghost.querySelector(".hint") as HTMLElement;
const menuEl = $("completion-menu");
const ctxCwd = $("ctx-cwd");
const ctxGit = $("ctx-git");
const ctxStatus = $("ctx-status");

// ───────────────────────── Profiles model ─────────────────────────

const COLORS = ["#f5a524", "#6aa8ff", "#7bd88f", "#c79bff", "#ff6b6b", "#5ed4e6", "#ff9ad5", "#d9dce5"];
const ICONS = ["⚡", "🪐", "🔥", "💰", "🌸", "🧪", "🛠", "🎮", "🚀", "🌙", "🐳", "📦", "🧠", "🎨", "🏠", "💼"];
const MAX_PANES = 4;

// ───────────────────────── Links ─────────────────────────

const openPath = (path: string) => invoke("open_path", { path }).catch(() => {});
/** Reading panel on the left of the terminal for Markdown files clicked in output. */
const revealPath = (path: string) => invoke("reveal_path", { path }).catch(() => {});
const mdPanel = new MarkdownPanel($("app"), $("main"), openPath, revealPath);

/** A click on a link or file path in terminal output. */
function openLink(target: LinkTarget) {
  if (target.kind === "url") invoke("open_external", { url: target.url }).catch(() => {});
  else if (!target.isDir && isMarkdown(target.path)) mdPanel.open(target.path, target.line);
  else openPath(target.path);
}

type Dir = "row" | "column";
type ShellKind = "zsh" | "bash";
/** How a split tab arranges its panes. */
type Layout = Dir | "grid";
type Side = "left" | "right" | "top" | "bottom";

interface SavedTab {
  cwd: string;
  title: string | null;
}

interface SavedGroup {
  panes: SavedTab[];
  dir: Layout;
  grid?: { x: number; y: number };
  sizes: number[];
  focus: number;
}

/** A sidebar tab: one terminal, or several shown side by side (split view). */
interface Group {
  id: string;
  panes: TerminalSession[];
  dir: Layout;
  sizes: number[];
  /** Grid layout: where the vertical (x) and horizontal (y) dividers sit. */
  grid: { x: number; y: number };
  focus: TerminalSession;
}

interface Profile {
  id: string;
  name: string;
  icon: string;
  color: string;
  startDir: string;
  env: Record<string, string>;
  shell: ShellKind;
  /** When the settings last changed (ms), for syncing between windows. */
  updated: number;
  groups: Group[];
  /** Focused session of this profile. */
  active: TerminalSession | null;
  /** Tabs restored from disk, started the first time the profile is opened. */
  pending: SavedGroup[];
  pendingActive: number;
}

interface SavedProfile {
  id: string;
  name: string;
  icon: string;
  color: string;
  startDir: string;
  env: Record<string, string>;
  shell?: ShellKind;
  updated?: number;
  tabs: (SavedGroup | SavedTab)[];
  activeTab: number;
}

const STORE_KEY = "usun.terminal.profiles.v1";
const DELETED_KEY = "usun.terminal.deleted.v1";

// Multiple windows share the profiles (settings, kept in localStorage). Each
// window has its own tabs, saved by the app per window ("slot") so every window
// comes back with its tabs after quitting. ⌘N windows start with one fresh tab.
const params = new URLSearchParams(location.search);
const isMainWindow = !params.get("window");
const openProfileId = params.get("profile");
const SLOT_KEY = "usun.terminal.slot";

/** One window's tabs, as saved in the app's windows.json. */
interface SavedWindow {
  /** When the window first opened (ms): windows reopen in this order. */
  opened: number;
  /** Profile shown in this window. */
  current?: string;
  profiles: Record<string, { tabs: (SavedGroup | SavedTab)[]; activeTab: number }>;
}
let slot = "";
let opened = Date.now();
/** Set once the user closes this window, so it stops saving its tabs. */
let windowClosed = false;
let lastWindowJson = "";
const profiles: Profile[] = [];
const owner = new Map<TerminalSession, Profile>();
const groupOf = new Map<TerminalSession, Group>();
const lastState = new Map<TerminalSession, SessionState>();
let current: Profile | null = null;
/** Focused session of the current profile (used by the input editor). */
let active: TerminalSession | null = null;
let renaming = false;
/** Stress test mode: throwaway profile, nothing saved. */
let stressMode = false;

const newId = () => Math.random().toString(36).slice(2, 10);
const equalSizes = (n: number) => Array.from({ length: n }, () => 1 / n);
const sessionsOf = (p: Profile) => p.groups.flatMap((g) => g.panes);

function normalizeGroup(x: SavedGroup | SavedTab): SavedGroup {
  if ("panes" in x) {
    const n = x.panes.length;
    return {
      panes: x.panes,
      dir: x.dir ?? "row",
      grid: x.grid ?? { x: 0.5, y: 0.5 },
      sizes: x.sizes?.length === n ? x.sizes : equalSizes(n),
      focus: x.focus ?? 0,
    };
  }
  return { panes: [x], dir: "row", sizes: [1], focus: 0 };
}

function makeProfile(p: Partial<SavedProfile> & { name: string }): Profile {
  return {
    id: p.id ?? newId(),
    name: p.name,
    icon: p.icon ?? ICONS[profiles.length % ICONS.length],
    color: p.color ?? COLORS[profiles.length % COLORS.length],
    startDir: p.startDir ?? "",
    env: p.env ?? {},
    shell: p.shell === "bash" ? "bash" : "zsh",
    updated: p.updated ?? 0,
    groups: [],
    active: null,
    pending: (p.tabs ?? []).map(normalizeGroup).filter((g) => g.panes.length),
    pendingActive: p.activeTab ?? 0,
  };
}

interface Store {
  profiles: SavedProfile[];
  current?: string;
}

function readStore(): Store | null {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    return raw ? (JSON.parse(raw) as Store) : null;
  } catch {
    return null; // corrupt store: start fresh
  }
}

function deletedIds(): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(DELETED_KEY) || "[]") as string[]);
  } catch {
    return new Set();
  }
}

/**
 * Find this window's saved tabs. At launch the first window takes the first
 * saved window and reopens the others. "legacy" = tabs saved by an older
 * version inside the profiles themselves.
 */
async function loadWindow(): Promise<SavedWindow | "legacy" | null> {
  slot = params.get("slot") || sessionStorage.getItem(SLOT_KEY) || newId();
  let win: SavedWindow | null = null;
  if (isMainWindow) {
    const all = await invoke<Record<string, SavedWindow> | null>("windows_restore").catch(() => null);
    if (all) {
      const saved = Object.entries(all).sort(([, a], [, b]) => (a.opened ?? 0) - (b.opened ?? 0));
      if (!saved.length) return "legacy";
      [slot, win] = saved[0];
      for (const [other] of saved.slice(1)) invoke("new_window", { profile: null, slot: other }).catch(() => {});
    }
  }
  // A window reopened at launch, or any window reloaded.
  if (!win) win = await invoke<SavedWindow | null>("windows_get", { slot }).catch(() => null);
  sessionStorage.setItem(SLOT_KEY, slot);
  if (win?.opened) opened = win.opened;
  return win;
}

function loadProfiles(win: SavedWindow | "legacy" | null) {
  if (stressMode) {
    profiles.push(makeProfile({ name: "Stress test" }));
    return profiles[0];
  }
  const data = readStore();
  if (data?.profiles.length) {
    const gone = deletedIds();
    for (const sp of data.profiles) {
      if (gone.has(sp.id)) continue;
      const saved = win === "legacy" ? sp : win?.profiles?.[sp.id];
      profiles.push(makeProfile({ ...sp, tabs: saved?.tabs ?? [], activeTab: saved?.activeTab ?? 0 }));
    }
    const want = openProfileId ?? (win === "legacy" ? data.current : win?.current ?? data.current);
    if (profiles.length) return profiles.find((p) => p.id === want) ?? profiles[0];
  }
  profiles.push(makeProfile({ name: t("defaultProfile") }));
  return profiles[0];
}

const definition = (p: Profile) => ({
  id: p.id,
  name: p.name,
  icon: p.icon,
  color: p.color,
  startDir: p.startDir,
  env: p.env,
  shell: p.shell,
  updated: p.updated,
});

/**
 * Pick up profile changes made in other windows: newer settings, new profiles,
 * and deletions (a deleted profile is kept only while it still has open tabs here).
 */
function syncFromStore() {
  if (stressMode) return;
  const data = readStore();
  if (!data) return;
  const gone = deletedIds();
  let changed = false;
  for (const sp of data.profiles) {
    if (gone.has(sp.id)) continue;
    const p = profiles.find((x) => x.id === sp.id);
    if (!p) {
      profiles.push(makeProfile({ ...sp, tabs: [], activeTab: 0 }));
      changed = true;
    } else if ((sp.updated ?? 0) > p.updated && editing !== p) {
      Object.assign(p, {
        name: sp.name,
        icon: sp.icon,
        color: sp.color,
        startDir: sp.startDir,
        env: sp.env,
        shell: sp.shell === "bash" ? "bash" : "zsh",
        updated: sp.updated ?? 0,
      });
      changed = true;
    }
  }
  for (const p of [...profiles]) {
    if (gone.has(p.id) && p !== current && p.groups.length === 0 && profiles.length > 1) {
      profiles.splice(profiles.indexOf(p), 1);
      changed = true;
    }
  }
  if (changed) {
    if (current) applyProfileColor(current);
    render();
  }
}

let saveTimer: number | undefined;
function save() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveNow, 300);
}

function saveNow() {
  clearTimeout(saveTimer);
  if (stressMode) return;
  syncFromStore();
  const gone = deletedIds();
  const kept = profiles.filter((p) => !gone.has(p.id));
  // Profile settings, shared by all windows. Tabs are saved per window below.
  const data: Store = {
    current: current?.id,
    profiles: kept.map((p): SavedProfile => ({ ...definition(p), tabs: [], activeTab: 0 })),
  };
  const json = JSON.stringify(data);
  if (json !== localStorage.getItem(STORE_KEY)) localStorage.setItem(STORE_KEY, json);
  if (windowClosed || !slot) return;
  const win: SavedWindow = { opened, current: current?.id, profiles: {} };
  for (const p of kept) {
    const saved = savedTabs(p);
    if (saved.tabs.length) win.profiles[p.id] = saved;
  }
  const winJson = JSON.stringify(win);
  if (winJson === lastWindowJson) return;
  lastWindowJson = winJson;
  invoke("windows_save", { slot, data: win }).catch(() => {});
}

/** A profile's tabs in this window, as saved (tabs not started yet included). */
function savedTabs(p: Profile): SavedWindow["profiles"][string] {
  if (!p.groups.length) return { tabs: p.pending, activeTab: p.pendingActive };
  return {
    tabs: [
      ...p.groups.map((g) => ({
        panes: g.panes.map((s) => ({ cwd: s.cwd, title: s.customTitle })),
        dir: g.dir,
        grid: g.grid,
        sizes: g.sizes,
        focus: Math.max(0, g.panes.indexOf(g.focus)),
      })),
      ...p.pending,
    ],
    activeTab: Math.max(0, p.groups.findIndex((g) => !!p.active && g.panes.includes(p.active))),
  };
}

function expandHome(dir: string) {
  const d = dir.trim();
  if (!d) return "";
  if (d === "~") return getHome();
  if (d.startsWith("~/")) return getHome() + d.slice(1);
  return d;
}

// ───────────────────────── Profiles, tabs & panes ─────────────────────────

function switchProfile(p: Profile, slideDir?: number) {
  if (current === p && p.groups.length) return;
  const dir = !current ? 0 : slideDir ?? Math.sign(profiles.indexOf(p) - profiles.indexOf(current));
  if (dir) slideOut(dir);
  if (current) {
    if (active) active.draft = input.value;
    sessionsOf(current).forEach((s) => s.hide());
    clearDividers();
  }
  current = p;
  active = null;
  applyProfileColor(p);

  if (p.pending.length) {
    const saved = p.pending;
    const which = p.pendingActive;
    p.pending = [];
    saved.forEach((g, i) => restoreGroup(p, g, i === which));
  }
  if (p.groups.length === 0) newTab(p, undefined, null, false);
  const target = p.active && groupOf.has(p.active) && owner.get(p.active) === p ? p.active : p.groups[0]?.focus;
  if (target) activateTab(target);
  else render();
  if (dir) slideIn(dir);
  save();
}

function applyProfileColor(p: Profile) {
  document.documentElement.style.setProperty("--accent", p.color);
}

// Arc-style slide: the old tab list leaves, the new one comes in from the other side.
// `from` is where the list already is (px) when a swipe was dragging it, so the
// motion continues from under the fingers instead of jumping.
// A little slower, with a soft ease-out (easeOutQuint) so it settles gently.
const SLIDE = { duration: 380, easing: "cubic-bezier(.22,1,.36,1)" };
let swipeOffset = 0;
function slideOut(dir: number) {
  // Fast switching: drop any list still leaving and finish the one coming in.
  tabsViewport.querySelectorAll(".tab-panel.leaving").forEach((n) => n.remove());
  tabList.getAnimations().forEach((a) => a.cancel());
  const panel = tabsViewport.querySelector("#tab-list") as HTMLElement;
  const ghostPanel = panel.cloneNode(true) as HTMLElement;
  ghostPanel.removeAttribute("id");
  ghostPanel.classList.add("leaving");
  ghostPanel.style.transition = "none";
  ghostPanel.scrollTop = panel.scrollTop;
  tabsViewport.appendChild(ghostPanel);
  const from = swipeOffset;
  const w = tabsViewport.clientWidth || 240;
  ghostPanel
    .animate(
      [
        { transform: `translateX(${from}px)`, opacity: Math.max(0.3, 1 - Math.abs(from) / w) },
        { transform: `translateX(${-dir * w}px)`, opacity: 0 },
      ],
      SLIDE,
    )
    .finished.then(() => ghostPanel.remove(), () => ghostPanel.remove());
}
function slideIn(dir: number) {
  const w = tabsViewport.clientWidth || 240;
  tabList.style.transition = "none";
  tabList.style.transform = "";
  tabList.style.opacity = "";
  swipeOffset = 0;
  tabList.animate(
    [
      { transform: `translateX(${dir * w * 0.6}px)`, opacity: 0 },
      { transform: "translateX(0)", opacity: 1 },
    ],
    SLIDE,
  );
}

function restoreGroup(p: Profile, sg: SavedGroup, focus: boolean) {
  let group: Group | undefined;
  sg.panes.forEach((tab, i) => {
    const s = newTab(p, tab.cwd, tab.title, false, group ? { group, index: i } : undefined);
    group = groupOf.get(s);
  });
  if (!group) return;
  group.dir = sg.dir;
  if (sg.grid) group.grid = sg.grid;
  if (sg.sizes.length === group.panes.length) group.sizes = sg.sizes;
  group.focus = group.panes[sg.focus] ?? group.panes[0];
  if (focus) p.active = group.focus;
}

function newGroup(s: TerminalSession): Group {
  const g: Group = { id: newId(), panes: [s], dir: "row", sizes: [1], grid: { x: 0.5, y: 0.5 }, focus: s };
  groupOf.set(s, g);
  return g;
}

/**
 * Start a new shell. By default it becomes a new tab; with `into` it's added
 * as a pane of an existing tab (split view).
 */
function newTab(
  p: Profile = current!,
  cwd?: string,
  title: string | null = null,
  focus = true,
  into?: { group: Group; index: number },
) {
  const startCwd = cwd || (p === current ? active?.cwd : undefined) || expandHome(p.startDir) || undefined;
  const s = new TerminalSession(terminals, {
    onChange: onSessionChange,
    onExit: closeTab,
    onShellInfo(key, value) {
      if (key === "Path") setShellPath(value);
      else if (key === "Aliases") setAliases(value);
      else if (key === "Histfile") history.load(value);
    },
    onFocus(sess) {
      if (sess !== active && !drag) activateTab(sess);
    },
    onLink: (_sess, target) => openLink(target),
    onReveal: revealPath,
  });
  s.customTitle = title;
  owner.set(s, p);
  if (into && into.group.panes.length < MAX_PANES) {
    into.group.panes.splice(into.index, 0, s);
    into.group.sizes = equalSizes(into.group.panes.length);
    groupOf.set(s, into.group);
  } else {
    p.groups.push(newGroup(s));
  }
  if (!p.active) p.active = s;

  // A terminal must be laid out before it starts so the shell gets the right size.
  const visible = p === current && !!active && groupOf.get(active) === groupOf.get(s);
  if (visible) showActive();
  else s.show();
  s.start(startCwd, p.env, p.shell).catch((err) => s.term.write(`\r\n\x1b[31m${t("failedShell")}: ${err}\x1b[0m\r\n`));
  if (!visible) s.hide();
  if (focus && p === current) activateTab(s);
  save();
  return s;
}

function activateTab(s: TerminalSession) {
  const p = owner.get(s)!;
  if (p !== current) {
    p.active = s;
    switchProfile(p);
    return;
  }
  if (active && active !== s) active.draft = input.value;
  groupOf.get(s)!.focus = s;
  p.active = s;
  active = s;
  showActive();
  input.value = s.draft;
  closeMenu();
  autoresize();
  updateGhost();
  render();
  syncFocus();
  save();
}

/** Show the active tab's panes (laid out side by side) and hide everything else. */
function showActive() {
  if (!current) return;
  const g = active ? groupOf.get(active) : undefined;
  for (const s of sessionsOf(current)) {
    if (g?.panes.includes(s)) s.show();
    else s.hide();
  }
  layout(g);
}

function layout(g?: Group) {
  clearDividers();
  if (!g) return;
  const split = g.panes.length > 1;
  g.panes.forEach((s) => s.setPaneState(split, s === g.focus));
  if (g.dir === "grid" && split) return layoutGrid(g);

  const dir = g.dir === "grid" ? "row" : g.dir;
  let pos = 0;
  g.panes.forEach((s, i) => {
    const size = g.sizes[i] ?? 1 / g.panes.length;
    s.setRect(dir === "row" ? { x: pos, y: 0, w: size, h: 1 } : { x: 0, y: pos, w: 1, h: size });
    if (i > 0) {
      const before = g.sizes.slice(0, i - 1).reduce((a, b) => a + b, 0);
      addDivider(dir, dir === "row" ? { left: `${pos * 100}%` } : { top: `${pos * 100}%` }, (fx, fy) => {
        const pair = g.sizes[i - 1] + g.sizes[i];
        const f = dir === "row" ? fx : fy;
        const a = Math.min(pair - 0.12, Math.max(0.12, f - before));
        g.sizes[i - 1] = a;
        g.sizes[i] = pair - a;
        layout(g);
      });
    }
    pos += size;
  });
}

/** 2 columns; 2 rows when there are 3–4 panes. An odd last pane spans the full width. */
function layoutGrid(g: Group) {
  const n = g.panes.length;
  const { x: gx, y: gy } = g.grid;
  const rows = n > 2 ? 2 : 1;
  g.panes.forEach((s, i) => {
    const r = Math.floor(i / 2);
    const c = i % 2;
    const alone = n % 2 === 1 && i === n - 1;
    s.setRect({
      x: alone ? 0 : c ? gx : 0,
      w: alone ? 1 : c ? 1 - gx : gx,
      y: rows === 1 ? 0 : r ? gy : 0,
      h: rows === 1 ? 1 : r ? 1 - gy : gy,
    });
  });
  const clamp = (v: number) => Math.min(0.85, Math.max(0.15, v));
  // vertical divider (only across the top row when the bottom pane spans)
  addDivider("row", { left: `${gx * 100}%`, bottom: "auto", height: `${(n === 3 ? gy : 1) * 100}%` }, (fx) => {
    g.grid.x = clamp(fx);
    layout(g);
  });
  if (rows === 2) {
    addDivider("column", { top: `${gy * 100}%` }, (_fx, fy) => {
      g.grid.y = clamp(fy);
      layout(g);
    });
  }
}

function setLayout(g: Group, dir: Layout) {
  g.dir = dir;
  g.sizes = equalSizes(g.panes.length);
  g.grid = { x: 0.5, y: 0.5 };
  if (active && g.panes.includes(active)) layout(g);
  render();
  save();
}

function clearDividers() {
  terminals.querySelectorAll(".pane-divider").forEach((d) => d.remove());
}

/** Draggable line between panes. `onMove` gets the pointer position as fractions of the terminal area. */
function addDivider(orient: Dir, style: Partial<CSSStyleDeclaration>, onMove: (fx: number, fy: number) => void) {
  const d = el("div", `pane-divider ${orient}`);
  Object.assign(d.style, style);
  d.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = terminals.getBoundingClientRect();
    const move = (ev: MouseEvent) => onMove((ev.clientX - rect.left) / rect.width, (ev.clientY - rect.top) / rect.height);
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove(`resizing-${orient}`);
      save();
    };
    document.body.classList.add(`resizing-${orient}`);
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  });
  terminals.appendChild(d);
}

/** Take a session out of its tab. Returns where it was, for picking what to focus next. */
function detach(s: TerminalSession) {
  const p = owner.get(s)!;
  const g = groupOf.get(s)!;
  groupOf.delete(s);
  const gi = p.groups.indexOf(g);
  const pi = g.panes.indexOf(s);
  g.panes.splice(pi, 1);
  if (g.panes.length === 0) {
    p.groups.splice(gi, 1);
    return { p, g: null as Group | null, gi };
  }
  g.sizes = equalSizes(g.panes.length);
  if (g.focus === s) g.focus = g.panes[Math.min(pi, g.panes.length - 1)];
  return { p, g: g as Group | null, gi };
}

/** After a structural change, make sure the profile's focus is valid and refresh the view. */
function reconcile(p: Profile, fallback?: { g: Group | null; gi: number }) {
  if (!p.active || owner.get(p.active) !== p || !groupOf.has(p.active)) {
    p.active = fallback?.g?.focus ?? p.groups[Math.min(fallback?.gi ?? 0, p.groups.length - 1)]?.focus ?? null;
  }
  if (p !== current) return render();
  if (p.active) {
    active = null;
    activateTab(p.active);
  } else {
    active = null;
    showActive();
    render();
  }
}

/** Remove a session from the model and screen (no re-render). */
function removeSession(s: TerminalSession) {
  const p = owner.get(s)!;
  const where = detach(s);
  owner.delete(s);
  lastState.delete(s);
  if (active === s) active = null;
  if (p.active === s) p.active = null;
  parkInput(s);
  s.dispose();
  return where;
}

/** Close one pane (or a whole tab if it has a single pane). */
function closeTab(s: TerminalSession) {
  const p = owner.get(s);
  if (!p || !groupOf.has(s)) return;
  reconcile(p, removeSession(s));
  save();
}

/** Programs still running in these shells (empty when they're all at a prompt). */
async function runningIn(list: TerminalSession[]): Promise<string[]> {
  if (stressMode) return [];
  const names = await Promise.all(list.map((s) => s.busy()));
  return names.filter((n): n is string => !!n);
}

/** Ask first when closing would stop a running program; resolves true to go ahead. */
async function okToClose(list: TerminalSession[], title: string, confirm: string) {
  const running = await runningIn(list);
  return running.length === 0 || ask({ title, running, confirm });
}

/** Close a pane from the UI (⌘W, ✕, menu): asks first if a program is running in it. */
function requestCloseTab(s: TerminalSession) {
  okToClose([s], t("askCloseTab"), t("askClose")).then((ok) => ok && closeTab(s));
}

/** Close every pane of a split tab with a single update. */
function closeGroup(g: Group) {
  const panes = [...g.panes];
  const p = owner.get(panes[0]);
  if (!p) return;
  let where: ReturnType<typeof detach> | undefined;
  for (const s of panes) where = removeSession(s);
  reconcile(p, where);
  save();
}

/** Split each pane of a tab back into its own tab. */
function separate(g: Group) {
  const p = owner.get(g.panes[0])!;
  const gi = p.groups.indexOf(g);
  const rest = g.panes.slice(1);
  rest.forEach((s, i) => {
    g.panes.splice(g.panes.indexOf(s), 1);
    p.groups.splice(gi + 1 + i, 0, newGroup(s));
  });
  g.sizes = [1];
  g.focus = g.panes[0];
  reconcile(p);
  save();
}

/** ⌘D / ⌘⇧D: open a new shell next to the focused pane. */
function splitNew(dir: Dir) {
  if (!active || !current) return;
  const g = groupOf.get(active)!;
  if (g.panes.length >= MAX_PANES) return;
  if (g.panes.length === 1) g.dir = dir;
  newTab(current, active.cwd, null, true, { group: g, index: g.panes.indexOf(active) + 1 });
}

function cycleTab(dir: number) {
  if (!current || current.groups.length < 2 || !active) return;
  const list = current.groups;
  const i = list.indexOf(groupOf.get(active)!);
  activateTab(list[(i + dir + list.length) % list.length].focus);
}

function cyclePane(dir: number) {
  if (!active) return;
  const panes = groupOf.get(active)!.panes;
  if (panes.length < 2) return;
  activateTab(panes[(panes.indexOf(active) + dir + panes.length) % panes.length]);
}

/** Next/previous profile. Stops at the first and last one (no wrap-around). */
function cycleProfile(dir: number) {
  if (!current) return;
  const next = profiles[profiles.indexOf(current) + dir];
  if (next) switchProfile(next, dir);
}

/** Whether there is a profile to move to in this direction (1 = next, -1 = previous). */
function canCycle(dir: number) {
  return !!current && !!profiles[profiles.indexOf(current) + dir];
}

/** + creates a profile and switches to it right away; edit it later with ⋯ or ⌘,. */
function addProfile() {
  // An icon and color no other profile uses, so the new one is easy to tell apart.
  const unused = <T,>(all: T[], used: T[]) => all.find((x) => !used.includes(x)) ?? all[profiles.length % all.length];
  const p = makeProfile({
    name: t("profileN", { n: profiles.length + 1 }),
    icon: unused(ICONS, profiles.map((q) => q.icon)),
    color: unused(COLORS, profiles.map((q) => q.color)),
    updated: Date.now(),
  });
  profiles.push(p);
  switchProfile(p, 1);
}

function deleteProfile(p: Profile) {
  if (profiles.length < 2) return;
  if (!stressMode) {
    const gone = deletedIds();
    gone.add(p.id);
    localStorage.setItem(DELETED_KEY, JSON.stringify([...gone]));
  }
  for (const s of sessionsOf(p)) {
    owner.delete(s);
    groupOf.delete(s);
    lastState.delete(s);
    parkInput(s);
    s.dispose();
  }
  p.groups = [];
  const i = profiles.indexOf(p);
  profiles.splice(i, 1);
  if (current === p) {
    current = null;
    active = null;
    clearDividers();
    switchProfile(profiles[Math.min(i, profiles.length - 1)]);
  } else {
    render();
  }
  save();
}

// ───────────────────────── Drag and drop ─────────────────────────

type Drop =
  | { kind: "reorder"; target: Group; after: boolean; el: HTMLElement }
  | { kind: "combine"; target: Group; el: HTMLElement }
  | { kind: "split"; pane: TerminalSession; side: Side; rect: DOMRect }
  | { kind: "profile"; profile: Profile; el: HTMLElement }
  | { kind: "end" };

let drag: {
  s: TerminalSession;
  source: HTMLElement;
  x: number;
  y: number;
  started: boolean;
  ghost?: HTMLElement;
  drop: Drop | null;
} | null = null;

const dropZone = el("div", "drop-zone");
dropZone.hidden = true;
terminals.appendChild(dropZone);

function startDrag(e: MouseEvent, s: TerminalSession, source: HTMLElement) {
  drag = { s, source, x: e.clientX, y: e.clientY, started: false, drop: null };
  window.addEventListener("mousemove", onDragMove);
  window.addEventListener("mouseup", onDragEnd);
}

function onDragMove(e: MouseEvent) {
  const d = drag;
  if (!d) return;
  if (!d.started) {
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 5) return;
    d.started = true;
    const g = d.source.cloneNode(true) as HTMLElement;
    g.classList.add("drag-ghost");
    g.style.width = `${d.source.offsetWidth}px`;
    document.body.appendChild(g);
    d.ghost = g;
    d.source.classList.add("drag-source");
    document.body.classList.add("dragging");
  }
  d.ghost!.style.transform = `translate(${e.clientX - 24}px, ${e.clientY - 20}px)`;
  d.drop = computeDrop(e.clientX, e.clientY, d.s);
  paintDrop(d.drop);
}

function computeDrop(x: number, y: number, s: TerminalSession): Drop | null {
  const hit = document.elementFromPoint(x, y) as HTMLElement | null;
  if (!hit || !current) return null;

  const icon = hit.closest<HTMLElement>(".space-icon");
  if (icon) {
    const p = profiles[Number(icon.dataset.index)];
    return p && p !== owner.get(s) ? { kind: "profile", profile: p, el: icon } : null;
  }

  const row = hit.closest<HTMLElement>("[data-group]");
  if (row && tabList.contains(row)) {
    const g = current.groups.find((x) => x.id === row.dataset.group);
    if (!g) return null;
    const r = row.getBoundingClientRect();
    const f = (y - r.top) / r.height;
    if (f < 0.28) return { kind: "reorder", target: g, after: false, el: row };
    if (f > 0.72) return { kind: "reorder", target: g, after: true, el: row };
    if (groupOf.get(s) === g || g.panes.length >= MAX_PANES) return null;
    return { kind: "combine", target: g, el: row };
  }
  if (tabsViewport.contains(hit)) return { kind: "end" };

  if (terminals.contains(hit) && active) {
    const g = groupOf.get(active)!;
    for (const pane of g.panes) {
      const r = pane.el.getBoundingClientRect();
      if (x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      if (pane === s) return null;
      if (groupOf.get(s) !== g && g.panes.length >= MAX_PANES) return null;
      const fx = (x - r.left) / r.width;
      const fy = (y - r.top) / r.height;
      const dist: Record<Side, number> = { left: fx, right: 1 - fx, top: fy, bottom: 1 - fy };
      const side = (Object.keys(dist) as Side[]).reduce((a, b) => (dist[a] <= dist[b] ? a : b));
      return { kind: "split", pane, side, rect: r };
    }
  }
  return null;
}

function paintDrop(d: Drop | null) {
  document
    .querySelectorAll(".drop-before, .drop-after, .drop-combine, .drop-target")
    .forEach((n) => n.classList.remove("drop-before", "drop-after", "drop-combine", "drop-target"));
  dropZone.hidden = true;
  if (!d) return;
  if (d.kind === "reorder") d.el.classList.add(d.after ? "drop-after" : "drop-before");
  else if (d.kind === "combine") d.el.classList.add("drop-combine");
  else if (d.kind === "profile") d.el.classList.add("drop-target");
  else if (d.kind === "split") {
    const base = terminals.getBoundingClientRect();
    const r = d.rect;
    const half = { left: r.left, top: r.top, width: r.width, height: r.height };
    if (d.side === "left" || d.side === "right") half.width = r.width / 2;
    else half.height = r.height / 2;
    if (d.side === "right") half.left = r.left + r.width / 2;
    if (d.side === "bottom") half.top = r.top + r.height / 2;
    Object.assign(dropZone.style, {
      left: `${half.left - base.left + 6}px`,
      top: `${half.top - base.top + 6}px`,
      width: `${half.width - 12}px`,
      height: `${half.height - 12}px`,
    });
    dropZone.hidden = false;
  }
}

function onDragEnd() {
  window.removeEventListener("mousemove", onDragMove);
  window.removeEventListener("mouseup", onDragEnd);
  const d = drag;
  drag = null;
  if (!d) return;
  if (!d.started) {
    if (d.s !== active) activateTab(d.s);
    return;
  }
  d.ghost?.remove();
  d.source.classList.remove("drag-source");
  document.body.classList.remove("dragging");
  paintDrop(null);
  if (d.drop) applyDrop(d.s, d.drop);
}

function applyDrop(s: TerminalSession, d: Drop) {
  const p = owner.get(s)!;
  const g0 = groupOf.get(s)!;

  if (d.kind === "profile") {
    const where = detach(s);
    owner.set(s, d.profile);
    d.profile.groups.push(newGroup(s));
    if (!d.profile.active) d.profile.active = s;
    s.hide();
    if (active === s) active = null;
    if (p.active === s) p.active = null;
    reconcile(p, where);
    save();
    return;
  }

  if (d.kind === "reorder" || d.kind === "end") {
    if (d.kind === "reorder" && d.target === g0 && g0.panes.length === 1) return;
    let g: Group;
    if (g0.panes.length === 1) {
      p.groups.splice(p.groups.indexOf(g0), 1);
      g = g0;
    } else {
      detach(s);
      g = newGroup(s);
    }
    if (d.kind === "end") p.groups.push(g);
    else p.groups.splice(p.groups.indexOf(d.target) + (d.after ? 1 : 0), 0, g);
  } else if (d.kind === "combine") {
    detach(s);
    d.target.panes.push(s);
    d.target.sizes = equalSizes(d.target.panes.length);
    groupOf.set(s, d.target);
  } else if (d.kind === "split") {
    const tg = groupOf.get(d.pane)!;
    detach(s);
    if (tg.panes.length === 1) tg.dir = d.side === "left" || d.side === "right" ? "row" : "column";
    const after = d.side === "right" || d.side === "bottom";
    tg.panes.splice(tg.panes.indexOf(d.pane) + (after ? 1 : 0), 0, s);
    tg.sizes = equalSizes(tg.panes.length);
    groupOf.set(s, tg);
  }
  p.active = s;
  active = null;
  activateTab(s);
  save();
}

function onSessionChange(s: TerminalSession) {
  const stateChanged = lastState.get(s) !== s.state;
  lastState.set(s, s.state);
  render();
  if (s === active && stateChanged) syncFocus();
  save();
}

function syncFocus() {
  if (!active || renaming || !modal.hidden) return;
  if (active.state === "idle") input.focus();
  else active.focus();
}

function startRename(s: TerminalSession, nameEl: HTMLElement) {
  renaming = true;
  nameEl.contentEditable = "plaintext-only";
  nameEl.textContent = s.title;
  nameEl.focus();
  document.getSelection()?.selectAllChildren(nameEl);
  const finish = (saveIt: boolean) => {
    if (!renaming) return;
    renaming = false;
    if (saveIt) s.customTitle = nameEl.textContent?.trim() || null;
    nameEl.contentEditable = "false";
    render();
    syncFocus();
    save();
  };
  nameEl.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") {
      e.preventDefault();
      finish(true);
    } else if (e.key === "Escape") finish(false);
  });
  nameEl.addEventListener("blur", () => finish(true), { once: true });
}

// ───────────────────────── Profile editor ─────────────────────────

const modal = $("modal");
const form = $<HTMLFormElement>("profile-form");
const pfName = $<HTMLInputElement>("pf-name");
const pfDir = $<HTMLInputElement>("pf-dir");
const pfEnv = $<HTMLTextAreaElement>("pf-env");
const pfShell = $<HTMLSelectElement>("pf-shell");
const pfColors = $("pf-colors");
const pfDelete = $<HTMLButtonElement>("pf-delete");
let editing: Profile | null = null;
let editColor = COLORS[0];
let editIcon = ICONS[0];
const pfIcons = $("pf-icons");

function openEditor(p: Profile, isNew = false) {
  editing = p;
  editColor = p.color;
  editIcon = p.icon;
  pfName.value = p.name;
  pfDir.value = p.startDir;
  pfShell.value = p.shell;
  pfEnv.value = Object.entries(p.env).map(([k, v]) => `${k}=${v}`).join("\n");
  pfDelete.hidden = profiles.length < 2;
  pfDelete.textContent = isNew ? t("discard") : t("deleteProfile");
  renderSwatches();
  modal.hidden = false;
  pfName.focus();
  pfName.select();
}

function renderIcons() {
  pfIcons.replaceChildren(
    ...ICONS.map((ic) => {
      const b = el("button", "icon-pick", ic);
      b.type = "button";
      b.classList.toggle("sel", ic === editIcon);
      b.addEventListener("click", () => {
        editIcon = ic;
        renderIcons();
      });
      return b;
    }),
  );
}

function renderSwatches() {
  renderIcons();
  pfColors.replaceChildren(
    ...COLORS.map((c) => {
      const b = el("button", "swatch");
      b.type = "button";
      b.style.background = c;
      b.classList.toggle("sel", c === editColor);
      b.addEventListener("click", () => {
        editColor = c;
        renderSwatches();
      });
      return b;
    }),
  );
}

function closeEditor() {
  modal.hidden = true;
  editing = null;
  syncFocus();
}

form.addEventListener("submit", (e) => {
  e.preventDefault();
  const p = editing;
  if (!p) return;
  p.name = pfName.value.trim() || p.name;
  p.color = editColor;
  p.startDir = pfDir.value.trim();
  p.shell = pfShell.value === "bash" ? "bash" : "zsh";
  p.updated = Date.now();
  p.env = {};
  for (const line of pfEnv.value.split("\n")) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)=(.*)$/.exec(line);
    if (m) p.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, "$2");
  }
  p.icon = editIcon;
  if (p === current) applyProfileColor(p);
  closeEditor();
  render();
  save();
});
$("pf-cancel").addEventListener("click", closeEditor);
pfDelete.addEventListener("click", () => {
  const p = editing;
  closeEditor();
  if (p) deleteProfile(p);
});
modal.addEventListener("mousedown", (e) => {
  if (e.target === modal) closeEditor();
});

// ───────────────────────── Rendering ─────────────────────────

function render() {
  if (!renaming) {
    renderSpaces();
    renderTabs();
  }
  renderContext();
}

/** Space title at the top of the sidebar and the profile icons at the bottom. */
function renderSpaces() {
  if (!current || profileDragging) return;
  (spaceTitle.querySelector(".icon") as HTMLElement).textContent = current.icon;
  (spaceTitle.querySelector(".name") as HTMLElement).textContent = current.name;
  spaceIcons.replaceChildren(
    ...profiles.map((p, i) => {
      const b = el("button", "space-icon", p.icon);
      b.classList.toggle("active", p === current);
      b.classList.toggle("running", p !== current && sessionsOf(p).some((s) => s.state === "running"));
      b.dataset.index = String(i);
      b.style.setProperty("--pc", p.color);
      b.title = `${p.name}${i < 9 ? `  (⌥⌘${i + 1})` : ""}`;
      b.addEventListener("click", () => switchProfile(p));
      b.draggable = false;
      b.addEventListener("dragstart", (e) => e.preventDefault()); // no native WebKit drag
      b.addEventListener("mousedown", (e) => startProfileDrag(e, b));
      b.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        const tabs = sessionsOf(p).length;
        showTabMenu(b, [
          { label: t("editProfile"), run: () => openEditor(p) },
          {
            label: t("deleteProfile"),
            confirm: t("deleteProfileConfirm", { n: tabs }),
            disabled: profiles.length < 2,
            run: () =>
              okToClose(sessionsOf(p), t("askDeleteProfile"), t("askDelete")).then((ok) => ok && deleteProfile(p)),
          },
        ]);
      });
      return b;
    }),
  );
  // Keep the current profile in view when the row scrolls.
  const cur = spaceIcons.querySelector<HTMLElement>(".space-icon.active");
  if (cur) {
    const left = cur.offsetLeft - spaceIcons.offsetLeft;
    if (left < spaceIcons.scrollLeft) spaceIcons.scrollLeft = left - 8;
    else if (left + cur.offsetWidth > spaceIcons.scrollLeft + spaceIcons.clientWidth)
      spaceIcons.scrollLeft = left + cur.offsetWidth - spaceIcons.clientWidth + 8;
  }
}

/**
 * Drag a profile's emoji sideways to reorder profiles. The others slide aside to
 * make room; the new order is saved (and ⌥⌘1–9 follow it). A plain click still switches.
 */
let profileDragging = false;
function startProfileDrag(e: MouseEvent, b: HTMLElement) {
  if (e.button !== 0) return;
  e.preventDefault(); // keeps WebKit from starting a text/element drag
  const icons = [...spaceIcons.querySelectorAll<HTMLElement>(".space-icon")];
  const from = icons.indexOf(b);
  if (from < 0 || icons.length < 2) return;
  const centers = icons.map((i) => {
    const r = i.getBoundingClientRect();
    return r.left + r.width / 2;
  });
  const step = centers[1] - centers[0]; // icons are all the same size
  const startX = e.clientX;
  let started = false;
  let to = from;
  const move = (ev: MouseEvent) => {
    const dx = ev.clientX - startX;
    if (!started) {
      if (Math.abs(dx) < 5) return;
      started = true;
      profileDragging = true; // hold off re-rendering the row (shell output re-renders it)
      b.classList.add("dragging");
      spaceIcons.classList.add("reordering");
    }
    // Stay inside the row, but allow half a slot past the ends: an icon counts as
    // passed once the pointer is beyond its center, so the end slots must be reachable.
    const x = Math.min(Math.max(centers[from] + dx, centers[0] - step / 2), centers[centers.length - 1] + step / 2);
    b.style.transform = `translateX(${x - centers[from]}px)`;
    to = centers.filter((c, i) => i !== from && c < x).length;
    icons.forEach((icon, i) => {
      if (i === from) return;
      const shift = from < to && i > from && i <= to ? -step : from > to && i >= to && i < from ? step : 0;
      icon.style.transform = shift ? `translateX(${shift}px)` : "";
    });
  };
  const up = () => {
    window.removeEventListener("mousemove", move);
    window.removeEventListener("mouseup", up);
    window.removeEventListener("blur", up);
    if (!started) return;
    profileDragging = false;
    // The pointerup is followed by a click: don't let it switch profiles.
    b.addEventListener("click", (ev) => ev.stopImmediatePropagation(), { capture: true, once: true });
    spaceIcons.classList.remove("reordering");
    b.classList.remove("dragging");
    icons.forEach((icon) => (icon.style.transform = ""));
    if (to !== from) {
      profiles.splice(to, 0, profiles.splice(from, 1)[0]);
      save();
    }
    render();
  };
  window.addEventListener("mousemove", move);
  window.addEventListener("mouseup", up);
  window.addEventListener("blur", up); // window lost focus mid-drag: don't get stuck
}

// Many profiles: the icon row scrolls with the wheel or a sideways swipe
// (instead of the swipe switching profiles).
spaceIcons.addEventListener(
  "wheel",
  (e) => {
    if (spaceIcons.scrollWidth <= spaceIcons.clientWidth) return;
    e.preventDefault();
    e.stopPropagation();
    spaceIcons.scrollLeft += Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
  },
  { passive: false },
);

// Drag the sidebar's right edge to resize it (double-click resets).
{
  const sidebar = $("sidebar");
  const KEY = "usun.sidebar.width";
  const DEFAULT = 240;
  const clamp = (w: number) => Math.min(420, Math.max(180, Math.round(w)));
  const saved = Number(localStorage.getItem(KEY));
  if (saved) sidebar.style.width = `${clamp(saved)}px`;
  const handle = el("div", "sidebar-resize");
  sidebar.appendChild(handle);
  handle.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    handle.setPointerCapture(e.pointerId);
    const startX = e.clientX;
    const startW = sidebar.getBoundingClientRect().width;
    document.body.classList.add("resizing-sidebar");
    const move = (ev: PointerEvent) => (sidebar.style.width = `${clamp(startW + ev.clientX - startX)}px`);
    handle.addEventListener("pointermove", move);
    handle.addEventListener(
      "pointerup",
      () => {
        handle.removeEventListener("pointermove", move);
        document.body.classList.remove("resizing-sidebar");
        localStorage.setItem(KEY, String(clamp(sidebar.getBoundingClientRect().width)));
      },
      { once: true },
    );
  });
  handle.addEventListener("dblclick", () => {
    sidebar.style.width = `${DEFAULT}px`;
    localStorage.removeItem(KEY);
  });
}

// Icons for well-known programs shown on a tab while they run.
const PROGRAMS: { names: string[]; glyph: string; bg: string; fg?: string }[] = [
  { names: ["claude"], glyph: "✳", bg: "#d97757", fg: "#fff" },
  { names: ["node", "npm", "pnpm", "yarn", "bun", "deno", "tsx", "vite", "next"], glyph: "⬢", bg: "#2f4a2a", fg: "#7bd88f" },
  { names: ["git", "lazygit", "gh"], glyph: "⎇", bg: "#4a2a24", fg: "#f1785a" },
  { names: ["docker", "docker-compose", "kubectl", "k9s"], glyph: "🐳", bg: "#1d3550" },
  { names: ["python", "python3", "pip", "pip3", "uv", "poetry", "ipython"], glyph: "🐍", bg: "#2b3448" },
  { names: ["cargo", "rustc", "rustup"], glyph: "🦀", bg: "#4a2e22" },
  { names: ["brew"], glyph: "🍺", bg: "#4a3c1f" },
  { names: ["ssh", "mosh", "scp", "sftp"], glyph: "🔑", bg: "#3a3324" },
  { names: ["vim", "nvim", "vi", "nano", "hx", "emacs"], glyph: "✎", bg: "#22402c", fg: "#7bd88f" },
  { names: ["top", "htop", "btop"], glyph: "📈", bg: "#2a2f45" },
];

function programBadge(s: TerminalSession) {
  const badge = el("span", "glyph");
  const prog = s.program;
  if (!prog) {
    badge.textContent = "›_";
    return badge;
  }
  const known = PROGRAMS.find((p) => p.names.includes(prog));
  badge.classList.add("program");
  badge.textContent = known?.glyph ?? "◆";
  badge.style.background = known?.bg ?? "#2b2f3c";
  badge.style.color = known?.fg ?? "#c9cee0";
  badge.title = prog;
  return badge;
}

/** One terminal row in the sidebar: program badge, title, folder, close button. */
function paneRow(s: TerminalSession, tag: "li" | "div") {
  const row: HTMLElement = el(tag, "tab");
  row.classList.toggle("running", s.state === "running");
  const name = el("div", "name", s.title);
  const sub = el("div", "sub", prettyPath(s.cwd) || t("starting"));
  const iconButton = (cls: string, icon: string, title: string, onClick: (b: HTMLElement) => void) => {
    const b = el("button", cls);
    b.innerHTML = icon;
    b.title = title;
    b.addEventListener("mousedown", (e) => e.stopPropagation());
    b.addEventListener("click", (e) => {
      e.stopPropagation();
      onClick(b);
    });
    return b;
  };
  // Warp-style: a small ⋮ / ✕ pill on the tab's top-right corner, shown on hover.
  const close =
    tag === "li"
      ? el("div", "tab-actions")
      : iconButton("close", ICON_CLOSE, t("closeTab"), () => requestCloseTab(s));
  if (tag === "li")
    close.append(
      iconButton("more", ICON_MORE, t("tabMore"), (b) =>
        showTabMenu(b, [
          { label: t("renameTab"), run: () => startRename(s, name) },
          { label: t("closeTab"), run: () => requestCloseTab(s) },
        ]),
      ),
      iconButton("close", ICON_CLOSE, t("closeTab"), () => requestCloseTab(s)),
    );
  row.addEventListener("mousedown", (e) => {
    if (e.button === 1) {
      e.preventDefault();
      requestCloseTab(s);
    } else if (e.button === 0 && !renaming) {
      startDrag(e, s, row);
    }
  });
  row.addEventListener("dblclick", () => startRename(s, name));
  row.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    showTabMenu(row, [
      { label: t("renameTab"), run: () => startRename(s, name) },
      { label: t("closeTab"), run: () => requestCloseTab(s) },
    ], { x: e.clientX, y: e.clientY });
  });
  row.append(programBadge(s), name, sub, close);
  return row;
}

/** The ⋮ menu of a sidebar tab. */
let tabMenu: HTMLElement | null = null;
type MenuItem = {
  label: string;
  run: () => void;
  /** Red, and takes a second click showing this text (for things that can't be undone). */
  confirm?: string;
  disabled?: boolean;
};
function showTabMenu(anchor: HTMLElement, items: MenuItem[], at?: { x: number; y: number }) {
  tabMenu?.remove();
  const menu = (tabMenu = el("div", "tab-menu"));
  for (const it of items) {
    const b = el("button", it.confirm ? "danger" : "", it.label) as HTMLButtonElement;
    b.disabled = !!it.disabled;
    let armed = false;
    b.addEventListener("click", () => {
      if (it.confirm && !armed) {
        armed = true;
        b.textContent = it.confirm;
        b.classList.add("armed");
        return;
      }
      menu.remove();
      it.run();
    });
    menu.append(b);
  }
  document.body.append(menu);
  // Below the anchor (or the click), or above it when there's no room (the profile bar).
  const r = at ? new DOMRect(at.x, at.y, 0, 0) : anchor.getBoundingClientRect();
  menu.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - menu.offsetWidth - 8))}px`;
  const below = r.bottom + 4;
  menu.style.top = `${below + menu.offsetHeight > window.innerHeight - 8 ? r.top - menu.offsetHeight - 4 : below}px`;
  anchor.closest(".tab")?.classList.add("menu-open");
  const away = (e: MouseEvent) => {
    if (menu.contains(e.target as Node)) return;
    menu.remove();
  };
  const obs = new MutationObserver(() => {
    if (menu.isConnected) return;
    anchor.closest(".tab")?.classList.remove("menu-open");
    document.removeEventListener("mousedown", away, true);
    obs.disconnect();
  });
  obs.observe(document.body, { childList: true });
  document.addEventListener("mousedown", away, true);
}

function renderTabs() {
  const groups = current?.groups ?? [];
  tabList.replaceChildren(
    ...groups.map((g, i) => {
      const isActive = !!active && g.panes.includes(active);
      const key = i < 9 ? `⌘${i + 1}` : "";
      if (g.panes.length === 1) {
        const row = paneRow(g.panes[0], "li");
        row.dataset.group = g.id;
        row.classList.toggle("active", isActive);
        row.title = key;
        return row;
      }
      // Split view: one compact card. Header (name, count, actions), then the
      // panes arranged like the real layout (2×2 for grid, columns for side by side).
      const card = el("li", `tab-group ${g.dir}`);
      card.dataset.group = g.id;
      card.classList.toggle("active", isActive);
      card.title = key;

      const LAYOUT_ICON: Record<Layout, string> = { row: "◫", column: "⊟", grid: "⊞" };
      const cwds = new Set(g.panes.map((s) => s.cwd));
      const label = cwds.size === 1 ? basename(g.panes[0].cwd) || "~" : t("nTerminals", { n: g.panes.length });
      const head = el("div", "group-head");
      head.append(el("span", "group-layout", LAYOUT_ICON[g.dir]), el("span", "group-label", label), el("span", "group-count", String(g.panes.length)));

      const actions = el("div", "group-actions");
      const button = (icon: string, title: string, onClick: () => void, sel = false) => {
        const b = el("button", "", icon);
        b.title = title;
        b.classList.toggle("sel", sel);
        b.addEventListener("mousedown", (e) => e.stopPropagation());
        b.addEventListener("click", (e) => {
          e.stopPropagation();
          onClick();
        });
        return b;
      };
      actions.append(
        button("◫", t("layoutRow"), () => setLayout(g, "row"), g.dir === "row"),
        button("⊟", t("layoutColumn"), () => setLayout(g, "column"), g.dir === "column"),
        button("⊞", t("layoutGrid"), () => setLayout(g, "grid"), g.dir === "grid"),
        el("span", "group-sep"),
        button("⧉", t("separate"), () => separate(g)),
        button("×", t("closeSplit"), () => closeGroup(g)),
      );
      head.append(actions);
      head.addEventListener("mousedown", (e) => {
        if (e.button === 0) activateTab(g.focus);
      });

      const panes = el("div", "group-panes");
      const cols = g.dir === "grid" ? 2 : g.dir === "row" && g.panes.length <= 3 ? g.panes.length : 1;
      panes.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
      g.panes.forEach((s, i) => {
        const row = paneRow(s, "div");
        row.classList.add("pane");
        row.classList.toggle("focused", s === g.focus);
        // odd last tile spans the full width in a grid
        if (cols === 2 && g.panes.length % 2 === 1 && i === g.panes.length - 1) row.style.gridColumn = "1 / -1";
        panes.append(row);
      });
      card.append(head, panes);
      return card;
    }),
  );
}

const mainEl = $("main");

/** Move the live input editor out of a pane that's about to be removed. */
function parkInput(s: TerminalSession) {
  if (s.el.contains(inputPanel)) {
    inputPanel.hidden = true;
    mainEl.appendChild(inputPanel);
  }
}

/**
 * Each pane has its own command line: the focused pane gets the live editor,
 * the others show a quiet preview (folder, branch, draft or running command).
 */
function renderPaneFooters() {
  const g = active ? groupOf.get(active) : undefined;
  if (!g) return;
  for (const s of g.panes) {
    // While a program runs it gets the whole pane; the command line comes back when it exits.
    s.footer.hidden = s.state === "running";
    if (s === active) {
      if (inputPanel.parentElement !== s.footer) {
        s.footer.replaceChildren(inputPanel);
        if (!renaming && modal.hidden && s.state === "idle") input.focus();
      }
      continue;
    }
    const preview = el("div", "pane-preview");
    const chips = el("div", "context");
    chips.append(el("span", "chip cwd", prettyPath(s.cwd) || "~"));
    if (s.gitBranch) chips.append(el("span", "chip git", `⎇ ${s.gitBranch}`));
    if (s.lastExit) chips.append(el("span", "chip status", t("exitCode", { code: s.lastExit })));
    const line =
      s.state === "running"
        ? el("div", "preview-line muted", t("phRunning", { cmd: s.runningCommand ?? t("command") }))
        : s.draft
          ? el("div", "preview-line", s.draft)
          : el("div", "preview-line muted", t("phIdle"));
    preview.append(chips, line);
    s.footer.replaceChildren(preview);
  }
}

function renderContext() {
  const s = active;
  emptyEl.hidden = !!s;
  inputPanel.hidden = !s;
  if (!s || !current) {
    titleEl.textContent = current?.name ?? "";
    return;
  }
  renderPaneFooters();
  ctxCwd.textContent = prettyPath(s.cwd) || "~";
  ctxGit.hidden = !s.gitBranch;
  ctxGit.textContent = s.gitBranch ? `⎇ ${s.gitBranch}` : "";
  ctxStatus.hidden = !s.lastExit;
  ctxStatus.textContent = s.lastExit ? t("exitCode", { code: s.lastExit }) : "";
  document.title = `${s.title} — ${current.name}`;
  titleEl.textContent = `${s.title} — ${prettyPath(s.cwd) || "~"}`;

  const idle = s.state === "idle";
  inputPanel.classList.toggle("busy", !idle);
  input.readOnly = !idle;
  input.placeholder =
    s.state === "idle"
      ? t("phIdle")
      : s.state === "running"
        ? t("phRunning", { cmd: s.runningCommand ?? t("command") })
        : s.state === "starting"
          ? t("phStarting")
          : t("phRaw");
  if (!idle) {
    closeMenu();
    updateGhost();
  }
}

// ───────────────────────── Input editor ─────────────────────────

function autoresize() {
  input.style.height = "auto";
  input.style.height = Math.min(input.scrollHeight, 200) + "px";
}

let ghostText: string | null = null;

function updateGhost() {
  const v = input.value;
  const atEnd = input.selectionStart === v.length && input.selectionEnd === v.length;
  ghostText = active?.state === "idle" && atEnd && v && !v.includes("\n") ? history.suggest(v) : null;
  ghostTyped.textContent = ghostText ? v : "";
  ghostHint.textContent = ghostText ? ghostText.slice(v.length) : "";
}

function acceptGhost() {
  if (!ghostText) return false;
  setValue(ghostText, ghostText.length);
  return true;
}

function setValue(v: string, caret: number) {
  input.value = v;
  input.setSelectionRange(caret, caret);
  autoresize();
  updateGhost();
}

function submit() {
  const s = active;
  if (!s || s.state !== "idle") return;
  const cmd = input.value;
  closeMenu();
  history.add(cmd);
  historyIndex = -1;
  setValue("", 0);
  s.draft = "";
  s.run(cmd);
}

// History navigation (↑/↓), filtered by what was typed, like zsh's up-line-or-search.
let historyIndex = -1;
let historyPrefix = "";

function historyStep(dir: 1 | -1) {
  if (historyIndex === -1) {
    if (dir === -1) return false;
    historyPrefix = input.value;
  }
  const next = history.find(historyPrefix, historyIndex, dir);
  if (next === -1) {
    if (dir === -1) {
      historyIndex = -1;
      setValue(historyPrefix, historyPrefix.length);
    }
    return true;
  }
  historyIndex = next;
  const v = history.entries[next];
  setValue(v, v.length);
  return true;
}

// ───────────────────────── Completion menu ─────────────────────────

interface MenuState {
  result: CompletionResult;
  index: number;
  /** User explicitly asked for / navigated the menu, so Enter accepts. */
  engaged: boolean;
}
let menu: MenuState | null = null;
let completionSeq = 0;
let completionTimer: number | undefined;

const KIND_ICON: Record<Kind, string> = {
  command: "⌘",
  alias: "@",
  builtin: "$",
  subcommand: "▸",
  option: "-",
  file: "▤",
  dir: "▰",
  branch: "⎇",
  script: "▶",
};

async function runCompletion(explicit: boolean) {
  const s = active;
  if (!s || s.state !== "idle") return;
  const seq = ++completionSeq;
  const caret = input.selectionStart;
  const result = await complete(input.value, caret, s.cwd || getHome());
  if (seq !== completionSeq || input.selectionStart !== caret) return; // stale
  const items = result.items;

  if (explicit) {
    if (items.length === 0) return closeMenu();
    if (items.length === 1) return applySuggestion(result, items[0]);
    // Insert the common prefix of all candidates, like a shell does.
    const lcp = commonPrefix(items.map((i) => i.insert));
    const typed = input.value.slice(result.from, result.to);
    if (lcp.length > typed.length && lcp.startsWith(typed)) {
      replaceRange(result.from, result.to, lcp);
      result.to = result.from + lcp.length;
    }
    showMenu(result, true);
  } else {
    // As-you-type: only when there's a partial word and something useful to offer.
    if (!result.partial || items.length === 0 || (items.length === 1 && items[0].label === result.partial)) return closeMenu();
    showMenu(result, menu?.engaged ?? false);
  }
}

function scheduleCompletion() {
  clearTimeout(completionTimer);
  completionTimer = window.setTimeout(() => runCompletion(false), 70);
}

function commonPrefix(list: string[]) {
  if (!list.length) return "";
  let p = list[0];
  for (const s of list) while (!s.startsWith(p)) p = p.slice(0, -1);
  return p;
}

function replaceRange(from: number, to: number, text: string) {
  const v = input.value;
  setValue(v.slice(0, from) + text + v.slice(to), from + text.length);
}

function applySuggestion(result: CompletionResult, item: Suggestion) {
  const after = input.value.slice(result.to);
  const space = item.noSpace || after.startsWith(" ") ? "" : " ";
  replaceRange(result.from, result.to, item.insert + space);
  closeMenu();
  if (item.noSpace) runCompletion(false); // keep going into the directory
}

function showMenu(result: CompletionResult, engaged: boolean) {
  menu = { result, index: 0, engaged };
  renderMenu();
}

function closeMenu() {
  completionSeq++;
  menu = null;
  menuEl.hidden = true;
}

function renderMenu() {
  if (!menu) return;
  const m = menu;
  menuEl.replaceChildren(
    ...m.result.items.slice(0, 200).map((item, i) => {
      const row = el("div", "item");
      row.classList.toggle("sel", i === m.index);
      row.append(el("span", `kind k-${item.kind}`, KIND_ICON[item.kind]), el("span", "label", item.label));
      if (item.description) row.append(el("span", "desc", item.description));
      row.addEventListener("mousedown", (e) => {
        e.preventDefault();
        applySuggestion(m.result, item);
      });
      return row;
    }),
  );
  menuEl.hidden = false;
  (menuEl.children[m.index] as HTMLElement | undefined)?.scrollIntoView({ block: "nearest" });
}

function moveMenu(dir: number) {
  if (!menu) return;
  const n = Math.min(menu.result.items.length, 200);
  menu.index = (menu.index + dir + n) % n;
  menu.engaged = true;
  renderMenu();
}

// ───────────────────────── Keyboard ─────────────────────────

input.addEventListener("input", () => {
  historyIndex = -1;
  autoresize();
  updateGhost();
  scheduleCompletion();
});

input.addEventListener("keydown", (e) => {
  if (e.isComposing || !active) return;
  const v = input.value;
  const start = input.selectionStart;
  const end = input.selectionEnd;
  const onFirstLine = !v.slice(0, start).includes("\n");
  const onLastLine = !v.slice(end).includes("\n");

  switch (e.key) {
    case "Enter":
      if (e.shiftKey) return; // newline
      e.preventDefault();
      if (menu?.engaged) applySuggestion(menu.result, menu.result.items[menu.index]);
      else submit();
      return;
    case "Tab":
      e.preventDefault();
      if (menu) applySuggestion(menu.result, menu.result.items[menu.index]);
      else runCompletion(true);
      return;
    case "Escape":
      if (menu) {
        e.preventDefault();
        closeMenu();
      }
      return;
    case "ArrowUp":
      if (menu) {
        e.preventDefault();
        moveMenu(-1);
      } else if (onFirstLine && historyStep(1)) e.preventDefault();
      return;
    case "ArrowDown":
      if (menu) {
        e.preventDefault();
        moveMenu(1);
      } else if (onLastLine && historyStep(-1)) e.preventDefault();
      return;
    case "ArrowRight":
      if (!e.shiftKey && !e.metaKey && start === v.length && acceptGhost()) e.preventDefault();
      return;
  }

  if (e.ctrlKey && !e.metaKey) {
    if (e.key === "c") {
      e.preventDefault();
      closeMenu();
      setValue("", 0);
    } else if (e.key === "l") {
      e.preventDefault();
      active.clear();
    } else if (e.key === "f" && start === v.length && acceptGhost()) {
      e.preventDefault();
    } else if (e.key === "r") {
      e.preventDefault();
      historyStep(1);
    }
  }
});

input.addEventListener("click", () => updateGhost());
input.addEventListener("blur", () => setTimeout(() => document.activeElement !== input && closeMenu(), 100));

// Zoom: ⌘+ / ⌘− step the whole window (sidebar, tabs, typing box, terminal) like
// Warp or a browser, ⌘0 resets. Applies to every window and is remembered.
function applyFontSize(n: number) {
  getCurrentWebview().setZoom(n / FONT_DEFAULT).catch(() => {});
}
applyFontSize(savedFontSize());
function zoom(dir: 1 | -1 | 0) {
  applyFontSize(storeFontSize(dir === 0 ? FONT_DEFAULT : savedFontSize() + dir));
}

// App-wide shortcuts. Capture phase so they work while the terminal has focus.
window.addEventListener(
  "keydown",
  (e) => {
    if (isAsking()) return; // the dialog handles its own keys
    if (!modal.hidden) {
      if (e.key === "Escape") {
        e.preventDefault();
        closeEditor();
      }
      return;
    }
    if (e.ctrlKey && e.key === "Tab") {
      e.preventDefault();
      cycleTab(e.shiftKey ? -1 : 1);
      return;
    }
    // Ctrl+ / Ctrl− / Ctrl+0 zoom too, like Warp and other terminals.
    if (e.ctrlKey && !e.metaKey && !e.altKey) {
      const dir =
        e.code === "Equal" || e.code === "NumpadAdd" ? 1
        : e.code === "Minus" || e.code === "NumpadSubtract" ? -1
        : e.code === "Digit0" || e.code === "Numpad0" ? 0
        : null;
      if (dir !== null) {
        e.preventDefault();
        e.stopPropagation();
        zoom(dir);
        return;
      }
    }
    if (!e.metaKey || !current) return;
    let handled = true;
    const digit = /^Digit([1-9])$/.exec(e.code)?.[1];
    if (e.altKey) {
      // ⌥⌘ = profiles
      if (digit) {
        const i = Number(digit) - 1;
        if (profiles[i]) switchProfile(profiles[i]);
      } else if (e.code === "ArrowUp") cycleProfile(-1);
      else if (e.code === "ArrowDown") cycleProfile(1);
      else handled = false;
    } else if (e.code === "KeyT" && !e.shiftKey) newTab();
    else if (e.code === "KeyN" && e.shiftKey) addProfile();
    else if (e.code === "KeyW" && !e.shiftKey) {
      // Close the focused tab/pane; with no tabs left, close the window.
      if (active) requestCloseTab(active);
      else getCurrentWindow().close();
    } else if (e.code === "KeyW" && e.shiftKey) getCurrentWindow().close();
    else if (e.code === "Comma") openEditor(current);
    else if (digit && !e.shiftKey) {
      const list = current.groups;
      const i = digit === "9" ? list.length - 1 : Number(digit) - 1;
      if (list[i]) activateTab(list[i].focus);
    } else if (e.code === "BracketLeft") e.shiftKey ? cycleTab(-1) : cyclePane(-1);
    else if (e.code === "BracketRight") e.shiftKey ? cycleTab(1) : cyclePane(1);
    else if (e.code === "KeyD") splitNew(e.shiftKey ? "column" : "row");
    else if (e.code === "KeyK") active?.clear();
    else if (e.code === "Equal" || e.code === "NumpadAdd") zoom(1);
    else if (e.code === "Minus" || e.code === "NumpadSubtract") zoom(-1);
    else if ((e.code === "Digit0" || e.code === "Numpad0") && !e.shiftKey) zoom(0);
    else handled = false;
    if (handled) {
      e.preventDefault();
      e.stopPropagation();
    }
  },
  true,
);

// Copy the terminal selection with ⌘C.
document.addEventListener("copy", (e) => {
  const t = active?.term;
  if (!t?.hasSelection()) return;
  const ae = document.activeElement as HTMLInputElement | null;
  if (ae && "selectionStart" in ae && ae.selectionStart !== ae.selectionEnd) return;
  e.clipboardData?.setData("text/plain", t.getSelection());
  e.preventDefault();
});

// Clicking the output while idle goes back to the input (unless selecting text).
terminals.addEventListener("mouseup", () => {
  if (active?.state === "idle" && !active.term.hasSelection()) input.focus();
});

$("new-tab").addEventListener("click", () => current && newTab());
$("empty-new").addEventListener("click", () => current && newTab());
$("new-profile").innerHTML = ICON_PLUS;
$("new-profile").addEventListener("click", addProfile);
$("space-edit").addEventListener("click", () => current && openEditor(current));

// Two-finger horizontal swipe on the sidebar switches profiles, like Arc.
// The list follows the fingers; past the threshold it switches and the slide
// continues from there. Trackpad momentum after a switch is ignored, but a new
// swipe (deltas speeding up again) is picked up right away.
{
  const sidebar = $("sidebar");
  let acc = 0;
  let locked = false;
  let lastAbs = 0;
  let idle: number | undefined;
  const THRESHOLD = 70;
  const follow = (x: number) => {
    const w = tabsViewport.clientWidth || 240;
    // rubber band: resists more the further it goes, and a lot at the first/last profile
    const max = canCycle(x < 0 ? 1 : -1) ? w * 0.45 : 28;
    x = Math.sign(x) * max * (1 - Math.exp(-Math.abs(x) / max));
    swipeOffset = x;
    tabList.style.transition = "none";
    tabList.style.transform = `translateX(${x}px)`;
    tabList.style.opacity = String(1 - Math.min(0.5, Math.abs(x) / w));
  };
  const snapBack = () => {
    swipeOffset = 0;
    tabList.style.transition = "transform .32s cubic-bezier(.22,1,.36,1), opacity .32s";
    tabList.style.transform = "";
    tabList.style.opacity = "";
  };
  sidebar.addEventListener(
    "wheel",
    (e) => {
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      const abs = Math.abs(e.deltaX);
      clearTimeout(idle);
      idle = window.setTimeout(() => {
        // fingers lifted and momentum done
        locked = false;
        lastAbs = 0;
        if (acc) snapBack();
        acc = 0;
      }, 140);
      if (locked) {
        // momentum only slows down; speeding up again means a new swipe
        if (abs > lastAbs + 6 && abs > 8) locked = false;
        else {
          lastAbs = abs;
          return;
        }
      }
      lastAbs = abs;
      acc += e.deltaX;
      follow(-acc * 0.55);
      if (Math.abs(acc) > THRESHOLD && canCycle(acc > 0 ? 1 : -1)) {
        locked = true;
        const dir = acc > 0 ? 1 : -1;
        acc = 0;
        cycleProfile(dir);
      }
    },
    { passive: false },
  );
}
window.addEventListener("beforeunload", saveNow);

// ⌘N / File → New Window: the menu asks the focused window, which opens a new
// window on its current profile.
// Closing the window (red button, ⇧⌘W) or quitting (⌘Q) asks first while programs run.
// A window the user closes forgets its tabs, unless it's the last one open:
// then they come back at next launch. Quitting (⌘Q) keeps every window's tabs.
getCurrentWindow().onCloseRequested(async (e) => {
  if (!(await okToClose(profiles.flatMap(sessionsOf), t("askCloseWindow"), t("askClose")))) {
    e.preventDefault();
    return;
  }
  saveNow();
  windowClosed = true;
  if (!stressMode && slot) await invoke("windows_close", { slot }).catch(() => {});
});
// ⌘Q: the app asks every window to save its tabs before it quits.
getCurrentWebviewWindow().listen("save-now", () => saveNow());
getCurrentWebviewWindow().listen<string[]>("confirm-quit", async (e) => {
  if (await ask({ title: t("askQuit"), running: e.payload, confirm: t("askQuitButton") })) invoke("exit_app");
});

getCurrentWebviewWindow().listen("request-new-window", () => {
  invoke("new_window", { profile: current?.id ?? null }).catch(() => {});
});
// Another window changed profiles: pick it up.
window.addEventListener("storage", (e) => {
  if (e.key === STORE_KEY || e.key === DELETED_KEY) syncFromStore();
  else if (e.key === "usun.fontSize") applyFontSize(savedFontSize());
});
window.addEventListener("focus", () => syncFromStore());
document.addEventListener("visibilitychange", saveNow);

// ───────────────────────── Language ─────────────────────────

const langToggle = $("lang-toggle");
function refreshLang() {
  applyStatic();
  mdPanel.applyLang();
  langToggle.textContent = getLang() === "mn" ? "МН" : "EN";
  render();
}
langToggle.addEventListener("click", () => {
  setLang(getLang() === "en" ? "mn" : "en");
  refreshLang();
});
refreshLang();

// ───────────────────────── Start ─────────────────────────

invoke<string>("home_dir")
  .then(setHome)
  .then(() => invoke<boolean>("stress_enabled"))
  .catch(() => false)
  .then(async (stress) => {
    stressMode = !!stress;
    switchProfile(loadProfiles(stressMode ? null : await loadWindow()));
    // Only the first window runs the test; windows it opens just behave normally.
    if (stressMode && isMainWindow) {
      runStress({
        newTab: () => newTab(current!),
        closeTab,
        closeSplitOf: (s) => {
          const g = groupOf.get(s);
          if (g) closeGroup(g);
        },
        activate: activateTab,
        splitNew,
        gridActive: () => {
          const g = active && groupOf.get(active);
          if (g) setLayout(g, "grid");
        },
        active: () => active,
        sessions: () => (current ? sessionsOf(current) : []),
      });
    }
  });
