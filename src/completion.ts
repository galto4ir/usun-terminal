import { invoke } from "@tauri-apps/api/core";
import { BUILTINS, SPECS, type Generator } from "./specs";
import { escapeArg, getHome, joinPath } from "./util";

export type Kind = "command" | "alias" | "builtin" | "subcommand" | "option" | "file" | "dir" | "branch" | "script";

export interface Suggestion {
  label: string;
  insert: string;
  kind: Kind;
  description?: string;
  /** Don't add a space after inserting (e.g. directories). */
  noSpace?: boolean;
}

export interface CompletionResult {
  from: number;
  to: number;
  partial: string;
  items: Suggestion[];
}

export const shellInfo = { path: "", commands: [] as string[], aliases: [] as string[] };

export function setShellPath(path: string) {
  if (path === shellInfo.path) return;
  shellInfo.path = path;
  invoke<string[]>("path_commands", { path })
    .then((c) => {
      shellInfo.commands = c;
      commandCache = null;
    })
    .catch(() => {});
}

export function setAliases(list: string) {
  shellInfo.aliases = list.split(" ").filter(Boolean);
  commandCache = null;
}

interface Token {
  value: string;
  start: number;
}

/** Split the current pipeline segment into words, honoring quotes and escapes. */
export function parseLine(src: string): { args: Token[]; current: Token | null } {
  let args: Token[] = [];
  let cur: Token | null = null;
  let quote: string | null = null;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === quote) quote = null;
      else if (c === "\\" && quote === '"' && i + 1 < src.length) cur!.value += src[++i];
      else cur!.value += c;
      continue;
    }
    if (c === "\\") {
      cur ??= { value: "", start: i };
      if (i + 1 < src.length) cur.value += src[++i];
      continue;
    }
    if (c === "'" || c === '"') {
      cur ??= { value: "", start: i };
      quote = c;
      continue;
    }
    if (/\s/.test(c)) {
      if (cur) args.push(cur);
      cur = null;
      continue;
    }
    if ("|;&()".includes(c)) {
      args = [];
      cur = null;
      continue;
    }
    cur ??= { value: "", start: i };
    cur.value += c;
  }
  return { args, current: cur };
}

let commandCache: Suggestion[] | null = null;
function commandItems(): Suggestion[] {
  if (commandCache) return commandCache;
  const seen = new Set<string>();
  const out: Suggestion[] = [];
  const add = (name: string, kind: Kind, description?: string) => {
    if (seen.has(name)) return;
    seen.add(name);
    out.push({ label: name, insert: escapeArg(name), kind, description: description ?? SPECS[name]?.description });
  };
  shellInfo.aliases.forEach((a) => add(a, "alias", "Alias"));
  Object.entries(BUILTINS).forEach(([n, d]) => add(n, "builtin", d));
  shellInfo.commands.forEach((c) => add(c, "command"));
  return (commandCache = out);
}

function rank(items: Suggestion[], partial: string): Suggestion[] {
  if (!partial) return items.slice(0, 300);
  const p = partial.toLowerCase();
  const scored: [number, Suggestion][] = [];
  for (const it of items) {
    const l = it.label;
    const ll = l.toLowerCase();
    const s = l.startsWith(partial) ? 0 : ll.startsWith(p) ? 1 : partial.length >= 2 && ll.includes(p) ? 2 : -1;
    if (s >= 0) scored.push([s, it]);
  }
  scored.sort((a, b) => a[0] - b[0] || a[1].label.length - b[1].label.length || a[1].label.localeCompare(b[1].label));
  return scored.slice(0, 300).map((x) => x[1]);
}

interface Entry {
  name: string;
  isDir: boolean;
}

async function pathItems(partial: string, cwd: string, dirsOnly: boolean): Promise<Suggestion[]> {
  const slash = partial.lastIndexOf("/");
  const dirPart = slash >= 0 ? partial.slice(0, slash + 1) : "";
  const base = slash >= 0 ? partial.slice(slash + 1) : partial;
  let dir = dirPart;
  if (dir.startsWith("~/")) dir = getHome() + dir.slice(1);
  const abs = dir.startsWith("/") ? dir : joinPath(cwd, dir);
  let entries: Entry[];
  try {
    entries = await invoke<Entry[]>("list_dir", { path: abs || "/", dirsOnly });
  } catch {
    return [];
  }
  const b = base.toLowerCase();
  return entries
    .filter((e) => (base.startsWith(".") || !e.name.startsWith(".")) && e.name.toLowerCase().startsWith(b))
    .slice(0, 300)
    .map((e) => ({
      label: e.name + (e.isDir ? "/" : ""),
      insert: escapeArg(dirPart + e.name) + (e.isDir ? "/" : ""),
      kind: e.isDir ? "dir" : "file",
      noSpace: e.isDir,
    }));
}

async function generate(gen: Generator, partial: string, cwd: string): Promise<Suggestion[]> {
  try {
    switch (gen) {
      case "dirs":
        return await pathItems(partial, cwd, true);
      case "files":
        return await pathItems(partial, cwd, false);
      case "branches": {
        const list = await invoke<string[]>("git_branches", { cwd });
        return rank(list.map((b) => ({ label: b, insert: escapeArg(b), kind: "branch" as const })), partial);
      }
      case "scripts": {
        const list = await invoke<string[]>("package_scripts", { cwd });
        return rank(list.map((s) => ({ label: s, insert: escapeArg(s), kind: "script" as const, description: "package.json script" })), partial);
      }
    }
  } catch {
    return [];
  }
}

const looksLikePath = (s: string) => s.includes("/") || s.startsWith(".") || s.startsWith("~");

export async function complete(text: string, caret: number, cwd: string): Promise<CompletionResult> {
  const before = text.slice(0, caret);
  const { args, current } = parseLine(before);
  const partial = current?.value ?? "";
  const from = current?.start ?? caret;
  const res = (items: Suggestion[]): CompletionResult => ({ from, to: caret, partial, items });

  // First word: a command.
  if (args.length === 0) {
    if (looksLikePath(partial)) return res(await pathItems(partial, cwd, false));
    return res(rank(commandItems(), partial));
  }

  const spec = SPECS[args[0].value];
  const words = args.slice(1).map((a) => a.value).filter((w) => !w.startsWith("-"));

  if (partial.startsWith("-")) {
    const opts = { ...(spec?.options ?? {}), ...((words[0] && spec?.subOptions?.[words[0]]) || {}) };
    const items = Object.entries(opts).map(([k, d]): Suggestion => ({ label: k, insert: k, kind: "option", description: d }));
    return res(rank(items, partial));
  }

  if (spec && !looksLikePath(partial)) {
    if (words.length === 0) {
      const subs = Object.entries(spec.subcommands ?? {}).map(
        ([k, d]): Suggestion => ({ label: k, insert: k, kind: "subcommand", description: d }),
      );
      const items = rank(subs, partial);
      if (spec.args) items.push(...(await generate(spec.args, partial, cwd)));
      if (items.length) return res(items);
    } else if (words.length === 1 && spec.subArgs?.[words[0]]) {
      return res(await generate(spec.subArgs[words[0]], partial, cwd));
    }
  }

  return res(await pathItems(partial, cwd, spec?.args === "dirs"));
}
