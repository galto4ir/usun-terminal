mod fsinfo;
mod pty;
mod shell;
mod windows;

use tauri::menu::{Menu, MenuBuilder, MenuItemBuilder, SubmenuBuilder};
use std::sync::atomic::{AtomicU32, Ordering};
use tauri::{AppHandle, Emitter, Manager, TitleBarStyle, WebviewUrl, WebviewWindowBuilder, Wry};

static WINDOW_COUNT: AtomicU32 = AtomicU32::new(0);

/// Open another terminal window, optionally starting on a given profile, or
/// (with `slot`) reopening a window saved at last quit with its tabs.
fn open_window(app: &AppHandle, profile: Option<String>, slot: Option<String>) -> tauri::Result<()> {
    let n = WINDOW_COUNT.fetch_add(1, Ordering::SeqCst) + 1;
    let mut url = format!("index.html?window={n}");
    let id = |v: &String| !v.is_empty() && v.chars().all(|c| c.is_ascii_alphanumeric());
    if let Some(p) = profile.filter(id) {
        url.push_str("&profile=");
        url.push_str(&p);
    }
    if let Some(s) = slot.filter(id) {
        url.push_str("&slot=");
        url.push_str(&s);
    }
    WebviewWindowBuilder::new(app, format!("win-{n}"), WebviewUrl::App(url.into()))
        .title("Usun Terminal")
        .inner_size(1180.0, 740.0)
        .min_inner_size(640.0, 400.0)
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
        .build()?;
    Ok(())
}

#[tauri::command]
fn new_window(app: AppHandle, profile: Option<String>, slot: Option<String>) -> Result<(), String> {
    open_window(&app, profile, slot).map_err(|e| e.to_string())
}

fn build_menu(app: &AppHandle) -> tauri::Result<Menu<Wry>> {
    let about = MenuItemBuilder::with_id("about", "About Usun Terminal").build(app)?;
    let new_window = MenuItemBuilder::with_id("new_window", "New Window")
        .accelerator("CmdOrCtrl+N")
        .build(app)?;
    // Our own Quit (not the predefined one), so we can ask first when programs are running.
    let quit = MenuItemBuilder::with_id("quit", "Quit Usun Terminal")
        .accelerator("CmdOrCtrl+Q")
        .build(app)?;
    let file = SubmenuBuilder::new(app, "File").item(&new_window).build()?;
    let app_menu = SubmenuBuilder::new(app, "Usun Terminal")
        .item(&about)
        .separator()
        .services()
        .separator()
        .hide()
        .hide_others()
        .show_all()
        .separator()
        .item(&quit)
        .build()?;
    // No "Close Window" item: ⌘W closes the current tab (handled in the UI).
    let edit = SubmenuBuilder::new(app, "Edit")
        .undo()
        .redo()
        .separator()
        .cut()
        .copy()
        .paste()
        .select_all()
        .build()?;
    let window = SubmenuBuilder::new(app, "Window")
        .minimize()
        .maximize()
        .separator()
        .fullscreen()
        .build()?;
    MenuBuilder::new(app).items(&[&app_menu, &file, &edit, &window]).build()
}

/// The macOS-style About window: small, fixed size, only a close button.
fn show_about(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("about") {
        let _ = w.set_focus();
        return;
    }
    let _ = WebviewWindowBuilder::new(app, "about", WebviewUrl::App("about.html".into()))
        .title("")
        .inner_size(400.0, 352.0)
        .resizable(false)
        .minimizable(false)
        .maximizable(false)
        .title_bar_style(TitleBarStyle::Overlay)
        .hidden_title(true)
        .visible(false) // shown by about.ts once sized to its content
        .center()
        .build();
}

/// Open a web or mail link in the default app. Only http(s):// and mailto: are allowed.
#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    if !(url.starts_with("https://") || url.starts_with("http://") || url.starts_with("mailto:")) {
        return Err("unsupported link".into());
    }
    std::process::Command::new("open").arg(&url).spawn().map(|_| ()).map_err(|e| e.to_string())
}

// ── Stress test mode (only when started with USUN_STRESS=1) ──

#[tauri::command]
fn stress_enabled() -> bool {
    std::env::var("USUN_STRESS").is_ok()
}

#[tauri::command]
fn stress_mode() -> String {
    std::env::var("USUN_STRESS").unwrap_or_default()
}

#[tauri::command]
fn write_stress_report(json: String) -> Result<(), String> {
    let path = std::env::var("USUN_STRESS_OUT").map_err(|_| "USUN_STRESS_OUT not set".to_string())?;
    std::fs::write(path, json).map_err(|e| e.to_string())
}

/// ⌘Q: quit right away, or, when programs are still running in some tab,
/// ask the focused window to confirm first (it calls `exit_app` on yes).
fn request_quit(app: &AppHandle) {
    let busy = app.state::<pty::PtyState>().busy_all();
    if busy.is_empty() {
        quit(app);
        return;
    }
    let windows: Vec<_> = app.webview_windows().into_iter().filter(|(l, _)| l != "about").collect();
    let target = windows
        .iter()
        .find(|(_, w)| w.is_focused().unwrap_or(false))
        .or_else(|| windows.iter().find(|(l, _)| busy.iter().any(|(bl, _)| bl == l)))
        .or(windows.first());
    match target {
        Some((label, w)) => {
            let _ = w.set_focus();
            let names: Vec<String> = busy.into_iter().map(|(_, n)| n).collect();
            let _ = app.emit_to(label.as_str(), "confirm-quit", names);
        }
        None => quit(app),
    }
}

/// Quit, after every window has saved its tabs (so they reopen at next launch).
fn quit(app: &AppHandle) {
    let _ = app.emit("save-now", ());
    let app = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(std::time::Duration::from_millis(250));
        app.exit(0);
    });
}

#[tauri::command]
fn exit_app(app: AppHandle) {
    quit(&app);
}

pub fn run() {
    tauri::Builder::default()
        .manage(pty::PtyState::default())
        .manage(windows::WindowStore::default())
        .setup(|app| {
            let dir = shell::install(app.handle())?;
            app.manage(shell::ShellDir(dir));
            let menu = build_menu(app.handle())?;
            app.set_menu(menu)?;
            app.on_menu_event(|app, event| {
                if event.id() == "about" {
                    show_about(app);
                } else if event.id() == "quit" {
                    request_quit(app);
                } else if event.id() == "new_window" {
                    // Ask the focused window to open the new one, so it can pass its profile.
                    let focused = app
                        .webview_windows()
                        .into_iter()
                        .find(|(label, w)| label != "about" && w.is_focused().unwrap_or(false));
                    match focused {
                        Some((label, _)) => {
                            let _ = app.emit_to(label.as_str(), "request-new-window", ());
                        }
                        None => {
                            let _ = open_window(app, None, None);
                        }
                    }
                }
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            pty::pty_spawn,
            pty::pty_write,
            pty::pty_resize,
            pty::pty_kill,
            fsinfo::home_dir,
            fsinfo::path_commands,
            fsinfo::list_dir,
            fsinfo::read_history,
            fsinfo::git_branch,
            fsinfo::git_branches,
            fsinfo::package_scripts,
            fsinfo::path_kind,
            fsinfo::read_text_file,
            fsinfo::open_path,
            fsinfo::reveal_path,
            open_external,
            new_window,
            pty::pty_count,
            pty::pty_busy,
            stress_enabled,
            stress_mode,
            write_stress_report,
            exit_app,
            windows::windows_restore,
            windows::windows_get,
            windows::windows_save,
            windows::windows_close,
        ])
        .on_window_event(|window, event| {
            // A closed window takes its shells with it.
            if let tauri::WindowEvent::Destroyed = event {
                window.state::<pty::PtyState>().kill_window(window.label());
            }
        })
        .run(tauri::generate_context!())
        .expect("error while running Usun Terminal");
}
