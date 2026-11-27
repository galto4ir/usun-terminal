import { Marked, type Tokens } from "marked";
import { invoke } from "@tauri-apps/api/core";
import { resolvePath } from "./links";
import { prettyPath } from "./util";
import { t } from "./i18n";
import { ICON_BACK, ICON_CLOSE, ICON_MORE } from "./icons";

const MD_EXT = /\.(md|markdown|mdown|mkd|mdx)$/i;
export const isMarkdown = (path: string) => MD_EXT.test(path);

const WIDTH_KEY = "usun.mdpanel.width";
const MODE_KEY = "usun.mdpanel.mode";
type Mode = "rendered" | "raw";
const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** GitHub-style heading ids, so "#section" links inside the file work. */
const slug = (s: string) =>
  s.toLowerCase().trim().replace(/<[^>]+>/g, "").replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");

// Raw HTML in a file is shown as text, never run: this page can talk to the shell.
const marked = new Marked({
  gfm: true,
  renderer: {
    html({ text }: Tokens.HTML | Tokens.Tag) {
      return escapeHtml(text);
    },
    heading({ tokens, depth }: Tokens.Heading) {
      const inner = this.parser.parseInline(tokens);
      return `<h${depth} id="${escapeHtml(slug(inner))}">${inner}</h${depth}>\n`;
    },
    link({ href, title, tokens }: Tokens.Link) {
      const inner = this.parser.parseInline(tokens);
      const tip = title ? ` title="${escapeHtml(title)}"` : "";
      return `<a data-href="${escapeHtml(href)}"${tip}>${inner}</a>`;
    },
    // Only web images load; local images would need file access from the page.
    image({ href, text }: Tokens.Image) {
      if (/^https:\/\//.test(href)) return `<img src="${escapeHtml(href)}" alt="${escapeHtml(text)}">`;
      return `<span class="md-img-alt">🖼 ${escapeHtml(text || href)}</span>`;
    },
  },
});

/**
 * A reading panel on the left of the terminal for Markdown files opened by clicking
 * them in terminal output. Links inside open the same way: web links in the browser,
 * other Markdown files in the panel, everything else in its default app.
 */
export class MarkdownPanel {
  readonly el: HTMLElement;
  private body: HTMLElement;
  private nameEl: HTMLElement;
  private pathEl: HTMLElement;
  private path: string | null = null;
  private history: string[] = [];
  private backBtn: HTMLButtonElement;
  private text: string | null = null;
  private error: string | null = null;
  private mode: Mode = localStorage.getItem(MODE_KEY) === "raw" ? "raw" : "rendered";

  constructor(
    host: HTMLElement,
    before: HTMLElement,
    private openOther: (path: string) => void,
    private reveal: (path: string) => void,
  ) {
    this.el = document.createElement("aside");
    this.el.id = "md-panel";
    this.el.hidden = true;
    this.el.innerHTML = `
      <div class="md-head" data-tauri-drag-region>
        <button class="md-back" hidden>${ICON_BACK}</button>
        <div class="md-title" data-tauri-drag-region><span class="md-name"></span><span class="md-path"></span></div>
        <div class="md-mode"><button data-mode="rendered"></button><button data-mode="raw"></button></div>
        <div class="md-actions">
          <button class="md-more">${ICON_MORE}</button>
          <button class="md-close">${ICON_CLOSE}</button>
        </div>
        <div class="md-menu" hidden>
          <button data-act="reload"></button>
          <button data-act="external"></button>
          <button data-act="reveal"></button>
        </div>
      </div>
      <div class="md-body"></div>
      <div class="md-resize"></div>`;
    host.insertBefore(this.el, before);
    const q = <T extends HTMLElement>(s: string) => this.el.querySelector(s) as T;
    this.body = q(".md-body");
    this.nameEl = q(".md-name");
    this.pathEl = q(".md-path");
    this.backBtn = q<HTMLButtonElement>(".md-back");

    const saved = Number(localStorage.getItem(WIDTH_KEY));
    this.el.style.width = `${saved >= 260 ? saved : 440}px`;

    this.backBtn.addEventListener("click", () => {
      const prev = this.history.pop();
      if (prev) this.load(prev, false);
    });
    const menu = q(".md-menu");
    const more = q(".md-more");
    more.addEventListener("click", (e) => {
      e.stopPropagation();
      menu.hidden = !menu.hidden;
      more.classList.toggle("on", !menu.hidden);
    });
    document.addEventListener("mousedown", (e) => {
      if (!menu.hidden && !menu.contains(e.target as Node) && e.target !== more && !more.contains(e.target as Node)) {
        menu.hidden = true;
        more.classList.remove("on");
      }
    });
    menu.addEventListener("click", (e) => {
      const act = (e.target as HTMLElement).closest<HTMLElement>("[data-act]")?.dataset.act;
      menu.hidden = true;
      more.classList.remove("on");
      if (!this.path || !act) return;
      if (act === "reload") this.load(this.path, false, true);
      else if (act === "external") this.openOther(this.path);
      else if (act === "reveal") this.reveal(this.path);
    });
    q(".md-close").addEventListener("click", () => this.close());
    this.el.querySelectorAll<HTMLButtonElement>(".md-mode button").forEach((b) =>
      b.addEventListener("click", () => {
        this.mode = b.dataset.mode as Mode;
        localStorage.setItem(MODE_KEY, this.mode);
        this.render();
        this.body.scrollTop = 0;
      }),
    );
    this.body.addEventListener("click", (e) => this.onLinkClick(e));
    this.initResize(q(".md-resize"));
    this.applyLang();
  }

  get isOpen() {
    return !this.el.hidden;
  }

  applyLang() {
    const q = (s: string) => this.el.querySelector(s) as HTMLElement;
    q(".md-back").title = t("mdBack");
    q(".md-more").title = t("mdMore");
    q('[data-act="reload"]').textContent = t("mdReload");
    q('[data-act="external"]').textContent = t("mdOpenInApp");
    q('[data-act="reveal"]').textContent = t("linkReveal");
    q(".md-close").title = t("mdClose");
    q('[data-mode="rendered"]').textContent = t("mdRendered");
    q('[data-mode="raw"]').textContent = t("mdRaw");
  }

  /** Open a file; with a line number (README.md:42) it opens on that line in Raw view. */
  async open(path: string, line?: number) {
    if (line) {
      this.mode = "raw";
      localStorage.setItem(MODE_KEY, "raw");
    }
    await this.load(path, this.isOpen && this.path !== path);
    if (line) {
      const row = this.body.querySelector<HTMLElement>(`.md-line[data-n="${line}"]`);
      if (row) {
        row.classList.add("hit");
        row.scrollIntoView({ block: "center" });
      }
    }
  }

  close() {
    this.el.hidden = true;
    this.path = null;
    this.history = [];
  }

  private async load(path: string, pushHistory: boolean, keepScroll = false) {
    const scroll = this.body.scrollTop;
    try {
      this.text = await invoke<string>("read_text_file", { path });
      this.error = null;
    } catch (err) {
      this.text = null;
      this.error = String(err);
    }
    if (pushHistory && this.path) this.history.push(this.path);
    this.path = path;
    this.backBtn.hidden = this.history.length === 0;
    this.nameEl.textContent = path.split("/").pop() || path;
    this.pathEl.textContent = prettyPath(path.slice(0, path.lastIndexOf("/")) || "/");
    this.render();
    this.body.scrollTop = keepScroll ? scroll : 0;
    this.el.hidden = false;
  }

  private render() {
    this.el.querySelectorAll<HTMLButtonElement>(".md-mode button").forEach((b) =>
      b.classList.toggle("sel", b.dataset.mode === this.mode),
    );
    this.body.classList.toggle("raw", this.mode === "raw");
    if (this.text == null) {
      this.body.innerHTML = `<p class="md-error">${escapeHtml(t("mdCantOpen"))}: ${escapeHtml(this.error ?? "")}</p>`;
    } else if (this.mode === "rendered") {
      this.body.innerHTML = marked.parse(this.text, { async: false }) as string;
    } else {
      // Raw: numbered lines, with headings, fences and list markers tinted.
      let inFence = false;
      const rows = this.text.replace(/\n$/, "").split("\n").map((line, i) => {
        const fence = /^\s*(```|~~~)/.test(line);
        const cls = fence || inFence ? "code" : /^#{1,6}\s/.test(line) ? "heading" : /^\s*([-*+]|\d+\.)\s/.test(line) ? "list" : /^\s*>/.test(line) ? "quote" : "";
        if (fence) inFence = !inFence;
        return `<div class="md-line" data-n="${i + 1}"><span class="n">${i + 1}</span><span class="t ${cls}">${escapeHtml(line) || " "}</span></div>`;
      });
      this.body.innerHTML = rows.join("");
    }
  }

  private onLinkClick(e: MouseEvent) {
    const a = (e.target as HTMLElement).closest<HTMLAnchorElement>("a[data-href]");
    if (!a) return;
    e.preventDefault();
    const href = a.dataset.href!;
    if (href.startsWith("#")) {
      const id = decodeURIComponent(href.slice(1));
      this.body.querySelector(`[id="${CSS.escape(id)}"]`)?.scrollIntoView({ behavior: "smooth" });
      return;
    }
    if (/^(https?:|mailto:)/i.test(href)) {
      invoke("open_external", { url: href }).catch(() => {});
      return;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(href) && !href.startsWith("file:")) return; // other schemes: ignore
    // A path relative to this file.
    const dir = this.path ? this.path.slice(0, this.path.lastIndexOf("/")) || "/" : "";
    const clean = decodeURIComponent(href.replace(/^file:\/\//, "").replace(/#.*$/, ""));
    const target = resolvePath(clean, dir);
    if (isMarkdown(target)) this.load(target, true);
    else this.openOther(target);
  }

  private initResize(handle: HTMLElement) {
    handle.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      handle.setPointerCapture(e.pointerId);
      const startX = e.clientX;
      const startW = this.el.getBoundingClientRect().width;
      document.body.classList.add("resizing-md");
      const move = (ev: PointerEvent) => {
        const max = Math.max(300, window.innerWidth - 480);
        const w = Math.min(max, Math.max(260, startW + ev.clientX - startX));
        this.el.style.width = `${w}px`;
      };
      const up = () => {
        handle.removeEventListener("pointermove", move);
        document.body.classList.remove("resizing-md");
        localStorage.setItem(WIDTH_KEY, String(Math.round(this.el.getBoundingClientRect().width)));
      };
      handle.addEventListener("pointermove", move);
      handle.addEventListener("pointerup", up, { once: true });
    });
  }
}
