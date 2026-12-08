/** English / Mongolian UI strings. Static HTML uses data-i18n* attributes. */

export type Lang = "en" | "mn";

const en = {
  newTab: "New Tab",
  newTabTitle: "New tab (⌘T)",
  newProfileTitle: "New profile (⌘⇧N)",
  editProfileTitle: "Edit profile (⌘,)",
  emptyTitle: "No sessions in this profile",
  emptyButton: "New session",
  emptyHint: "or press ⌘T",
  profile: "Profile",
  name: "Name",
  icon: "Icon",
  color: "Color",
  startFolder: "Start folder",
  startFolderPlaceholder: "~ (home)",
  envVars: "Environment variables",
  envHint: "One KEY=value per line. Applies to new sessions.",
  deleteProfile: "Delete profile",
  discard: "Discard",
  cancel: "Cancel",
  save: "Save",
  closeTab: "Close tab (⌘W)",
  tabMore: "More",
  renameTab: "Rename",
  editProfile: "Edit profile…",
  deleteProfileConfirm: "Click again to delete · closes {n} tab(s)",
  askCloseTab: "Close this tab?",
  askCloseWindow: "Close this window?",
  askDeleteProfile: "Delete this profile?",
  askQuit: "Quit Usun Terminal?",
  askRunningOne: "This program is still running. Closing will stop it.",
  askRunningMany: "{n} programs are still running. Closing will stop them.",
  askClose: "Close",
  askQuitButton: "Quit",
  askDelete: "Delete",
  starting: "starting…",
  savedTabs: "{n} saved tab(s)",
  noSessions: "no sessions",
  exitCode: "✕ exit {code}",
  defaultProfile: "Default",
  profileN: "Profile {n}",
  phIdle: "Type a command",
  phRunning: "Running {cmd} — type in the terminal above · ⌃C to stop",
  phStarting: "Starting shell…",
  phRaw: "Shell integration not detected — type directly in the terminal above",
  command: "command",
  failedShell: "Failed to start shell",
  langTitle: "Language / Хэл",
  separate: "Separate",
  closeSplit: "Close split",
  layoutRow: "Side by side",
  layoutColumn: "Stacked",
  layoutGrid: "Grid",
  nTerminals: "{n} terminals",
  shellLabel: "Shell",
  shellHint: "Used for new tabs in this profile.",
  mdBack: "Back",
  mdReload: "Reload",
  mdOpenInApp: "Open in default app",
  mdClose: "Close",
  mdCantOpen: "Couldn't open this file",
  mdRendered: "Rendered",
  mdRaw: "Raw",
  mdMore: "More",
  linkOpen: "Open link",
  linkOpenFile: "Open file",
  linkOpenFolder: "Open folder",
  linkReveal: "Show in Finder",
  linkClick: "[Click]",
};

const mn: typeof en = {
  newTab: "Шинэ таб",
  newTabTitle: "Шинэ таб (⌘T)",
  newProfileTitle: "Шинэ профайл (⌘⇧N)",
  editProfileTitle: "Профайл засах (⌘,)",
  emptyTitle: "Энэ профайлд сешн алга",
  emptyButton: "Шинэ сешн",
  emptyHint: "эсвэл ⌘T дарна уу",
  profile: "Профайл",
  name: "Нэр",
  icon: "Дүрс",
  color: "Өнгө",
  startFolder: "Эхлэх хавтас",
  startFolderPlaceholder: "~ (гэр хавтас)",
  envVars: "Орчны хувьсагчууд",
  envHint: "Мөр бүрт нэг KEY=утга. Шинэ сешнүүдэд үйлчилнэ.",
  deleteProfile: "Профайл устгах",
  discard: "Хаях",
  cancel: "Цуцлах",
  save: "Хадгалах",
  closeTab: "Таб хаах (⌘W)",
  tabMore: "Бусад",
  renameTab: "Нэр өөрчлөх",
  editProfile: "Профайл засах…",
  deleteProfileConfirm: "Устгахын тулд дахин дарна уу · {n} таб хаагдана",
  askCloseTab: "Энэ табыг хаах уу?",
  askCloseWindow: "Энэ цонхыг хаах уу?",
  askDeleteProfile: "Энэ профайлыг устгах уу?",
  askQuit: "Usun Terminal-аас гарах уу?",
  askRunningOne: "Энэ програм ажиллаж байна. Хаавал зогсоно.",
  askRunningMany: "{n} програм ажиллаж байна. Хаавал бүгд зогсоно.",
  askClose: "Хаах",
  askQuitButton: "Гарах",
  askDelete: "Устгах",
  starting: "эхэлж байна…",
  savedTabs: "{n} хадгалсан таб",
  noSessions: "сешн алга",
  exitCode: "✕ код {code}",
  defaultProfile: "Үндсэн",
  profileN: "Профайл {n}",
  phIdle: "Команд бичнэ үү",
  phRunning: "{cmd} ажиллаж байна — дээрх терминалд бичнэ үү · ⌃C зогсоох",
  phStarting: "Shell ачаалж байна…",
  phRaw: "Shell интеграц илэрсэнгүй — дээрх терминалд шууд бичнэ үү",
  command: "команд",
  failedShell: "Shell эхлүүлж чадсангүй",
  langTitle: "Language / Хэл",
  separate: "Салгах",
  closeSplit: "Хуваалтыг хаах",
  layoutRow: "Зэрэгцүүлэх",
  layoutColumn: "Дээш доош",
  layoutGrid: "Тор",
  nTerminals: "{n} терминал",
  shellLabel: "Shell",
  shellHint: "Энэ профайлын шинэ табуудад хэрэглэнэ.",
  mdBack: "Буцах",
  mdReload: "Дахин ачаалах",
  mdOpenInApp: "Үндсэн програмаар нээх",
  mdClose: "Хаах",
  mdCantOpen: "Энэ файлыг нээж чадсангүй",
  mdRendered: "Харагдац",
  mdRaw: "Эх",
  mdMore: "Бусад",
  linkOpen: "Холбоос нээх",
  linkOpenFile: "Файл нээх",
  linkOpenFolder: "Хавтас нээх",
  linkReveal: "Finder-т харуулах",
  linkClick: "[Дарах]",
};

export type Key = keyof typeof en;
const dict: Record<Lang, typeof en> = { en, mn };
const STORE = "usun.lang";

let lang: Lang =
  (localStorage.getItem(STORE) as Lang | null) ?? (navigator.language.toLowerCase().startsWith("mn") ? "mn" : "en");

export function getLang() {
  return lang;
}

export function t(key: Key, vars: Record<string, string | number> = {}): string {
  let s = dict[lang][key] ?? en[key];
  if (lang === "en" && key === "savedTabs") s = Number(vars.n) === 1 ? "{n} saved tab" : "{n} saved tabs";
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ""));
}

/** Fill elements marked with data-i18n (text), data-i18n-title, data-i18n-placeholder. */
export function applyStatic(root: ParentNode = document) {
  document.documentElement.lang = lang;
  root.querySelectorAll<HTMLElement>("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n as Key)));
  root.querySelectorAll<HTMLElement>("[data-i18n-title]").forEach((el) => (el.title = t(el.dataset.i18nTitle as Key)));
  root
    .querySelectorAll<HTMLInputElement>("[data-i18n-placeholder]")
    .forEach((el) => (el.placeholder = t(el.dataset.i18nPlaceholder as Key)));
}

export function setLang(l: Lang) {
  lang = l;
  localStorage.setItem(STORE, l);
  applyStatic();
}
