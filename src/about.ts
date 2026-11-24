import { invoke } from "@tauri-apps/api/core";
import { getTauriVersion, getVersion } from "@tauri-apps/api/app";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";

declare const __BUILD__: string;

const $ = (id: string) => document.getElementById(id)!;

const win = getCurrentWindow();

Promise.all([
  getVersion().then((v) => ($("version").textContent = `Version ${v} (${__BUILD__})`)),
  getTauriVersion().then((v) => ($("engine").textContent = `Tauri Version ${v}`)),
]).finally(async () => {
  // Fit the window to its content, then show it centered.
  await win.setSize(new LogicalSize(400, Math.ceil(document.body.scrollHeight)));
  await win.center();
  await win.show();
  await win.setFocus();
});

document.querySelectorAll<HTMLElement>("[data-href]").forEach((a) =>
  a.addEventListener("click", () => invoke("open_external", { url: a.dataset.href }).catch(() => {})),
);

window.addEventListener("keydown", (e) => {
  if (e.key === "Escape" || (e.metaKey && e.code === "KeyW")) win.close();
});
