let home = "";

export function setHome(h: string) {
  home = h;
}
export function getHome() {
  return home;
}

export function prettyPath(p: string): string {
  if (!p) return "";
  if (home && (p === home || p.startsWith(home + "/"))) return "~" + p.slice(home.length);
  return p;
}

export function basename(p: string): string {
  if (!p) return "";
  const pretty = prettyPath(p);
  if (pretty === "~" || pretty === "/") return pretty;
  return pretty.replace(/\/+$/, "").split("/").pop() || pretty;
}

export function joinPath(base: string, rel: string): string {
  if (!rel) return base;
  return base.replace(/\/+$/, "") + "/" + rel;
}

/** Escape a word so the shell reads it literally. */
export function escapeArg(s: string): string {
  return s.replace(/([ \t'"\\$`!&;|()<>*?#{}\[\]])/g, "\\$1");
}

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
