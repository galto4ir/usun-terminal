import { invoke } from "@tauri-apps/api/core";

/** Command history, most recent first. */
class History {
  entries: string[] = [];
  private loadedFile: string | null = null;

  async load(file: string) {
    if (this.loadedFile === file) return;
    this.loadedFile = file;
    try {
      const items = await invoke<string[]>("read_history", { path: file });
      const seen = new Set(this.entries);
      for (const it of items) {
        if (!seen.has(it)) {
          seen.add(it);
          this.entries.push(it);
        }
      }
    } catch {
      /* no history file */
    }
  }

  add(cmd: string) {
    const c = cmd.trim();
    if (!c) return;
    const i = this.entries.indexOf(c);
    if (i >= 0) this.entries.splice(i, 1);
    this.entries.unshift(c);
  }

  /** Most recent single-line entry that extends `prefix`. */
  suggest(prefix: string): string | null {
    if (!prefix.trim()) return null;
    for (const e of this.entries) {
      if (e.length > prefix.length && e.startsWith(prefix) && !e.includes("\n")) return e;
    }
    return null;
  }

  /** Walk history entries that start with `prefix`, from index `from` in direction `dir`. */
  find(prefix: string, from: number, dir: 1 | -1): number {
    for (let i = from + dir; i >= 0 && i < this.entries.length; i += dir) {
      if (this.entries[i].startsWith(prefix)) return i;
    }
    return -1;
  }
}

export const history = new History();
