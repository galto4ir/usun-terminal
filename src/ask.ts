import { el } from "./util";
import { t } from "./i18n";

/**
 * A small "are you sure?" dialog, shown before closing a tab, window or the
 * app while programs are still running in it. Enter confirms, Esc cancels.
 */
let open: Promise<boolean> | null = null;

export const isAsking = () => open !== null;

export function ask(opts: { title: string; running: string[]; confirm: string }): Promise<boolean> {
  if (open) return Promise.resolve(false);
  return (open = new Promise<boolean>((resolve) => {
    const prevFocus = document.activeElement as HTMLElement | null;
    const overlay = el("div", "ask-overlay");
    const box = el("div", "dialog ask");
    const n = opts.running.length;
    const list = el("ul", "ask-list");
    const shown = opts.running.slice(0, 5);
    for (const name of shown) list.append(el("li", "", name.length > 80 ? name.slice(0, 79) + "…" : name));
    if (n > shown.length) list.append(el("li", "more", `+${n - shown.length}`));
    const cancel = el("button", "", t("cancel")) as HTMLButtonElement;
    const ok = el("button", "primary danger-fill", opts.confirm) as HTMLButtonElement;
    const actions = el("div", "actions");
    actions.append(el("div", "spacer"), cancel, ok);
    box.append(
      el("h3", "", opts.title),
      el("p", "ask-body", n === 1 ? t("askRunningOne") : t("askRunningMany", { n })),
      list,
      actions,
    );
    overlay.append(box);
    document.body.append(overlay);
    ok.focus();

    const done = (v: boolean) => {
      window.removeEventListener("keydown", onKey, true);
      overlay.remove();
      open = null;
      prevFocus?.focus?.();
      resolve(v);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" || (e.metaKey && e.key === ".")) done(false);
      else if (e.key === "Enter") done(document.activeElement !== cancel);
      else if (e.key === "Tab") (document.activeElement === ok ? cancel : ok).focus();
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", onKey, true);
    cancel.addEventListener("click", () => done(false));
    ok.addEventListener("click", () => done(true));
    overlay.addEventListener("mousedown", (e) => e.target === overlay && done(false));
  }));
}
