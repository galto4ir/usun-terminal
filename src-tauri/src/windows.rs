//! Open windows and their tabs, saved to `windows.json` in the app data folder
//! so every window comes back with its tabs after Usun Terminal quits.
//!
//! Each window has a "slot" id. The file maps slot → that window's state (JSON
//! written by the UI: which profile is open and the tabs of each profile).
//! Written straight to disk on every save, since quitting doesn't wait for the
//! web view to flush its own storage.

use serde_json::{Map, Value};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use tauri::{AppHandle, Manager, WebviewWindow};

#[derive(Default)]
pub struct WindowStore {
    slots: Mutex<Option<Map<String, Value>>>,
    restored: AtomicBool,
}

fn file(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_data_dir().ok().map(|d| d.join("windows.json"))
}

fn valid_slot(slot: &str) -> bool {
    !slot.is_empty() && slot.len() <= 32 && slot.chars().all(|c| c.is_ascii_alphanumeric())
}

impl WindowStore {
    /// Run `f` on the saved slots (read from disk the first time).
    fn with<R>(&self, app: &AppHandle, f: impl FnOnce(&mut Map<String, Value>) -> R) -> R {
        let mut guard = self.slots.lock().unwrap();
        let slots = guard.get_or_insert_with(|| {
            file(app)
                .and_then(|p| std::fs::read_to_string(p).ok())
                .and_then(|s| serde_json::from_str::<Value>(&s).ok())
                .and_then(|v| v.as_object().cloned())
                .unwrap_or_default()
        });
        f(slots)
    }

    fn write(app: &AppHandle, slots: &Map<String, Value>) {
        let Some(path) = file(app) else { return };
        if let Some(dir) = path.parent() {
            let _ = std::fs::create_dir_all(dir);
        }
        // Write a temp file, then rename: a crash mid-write never leaves half a file.
        let tmp = path.with_extension("json.tmp");
        if let Ok(text) = serde_json::to_string(slots) {
            if std::fs::write(&tmp, text).is_ok() {
                let _ = std::fs::rename(&tmp, &path);
            }
        }
    }
}

/// The windows saved at last quit, once per app run (later calls, such as a
/// reloaded window, get nothing, so windows aren't reopened twice).
#[tauri::command]
pub fn windows_restore(app: AppHandle, state: tauri::State<WindowStore>) -> Option<Map<String, Value>> {
    if state.restored.swap(true, Ordering::SeqCst) {
        return None;
    }
    Some(state.with(&app, |s| s.clone()))
}

/// One window's saved state, if any (for a window reopened at launch).
#[tauri::command]
pub fn windows_get(app: AppHandle, state: tauri::State<WindowStore>, slot: String) -> Option<Value> {
    state.with(&app, |s| s.get(&slot).cloned())
}

/// Save one window's state (a JSON object).
#[tauri::command]
pub fn windows_save(app: AppHandle, state: tauri::State<WindowStore>, slot: String, data: Value) -> Result<(), String> {
    if !valid_slot(&slot) || !data.is_object() {
        return Err("bad window state".into());
    }
    state.with(&app, |s| {
        s.insert(slot, data);
        WindowStore::write(&app, s);
    });
    Ok(())
}

/// A window is being closed by the user (not by quitting). Forget its tabs,
/// unless it's the last terminal window: then they come back at next launch.
#[tauri::command]
pub fn windows_close(app: AppHandle, window: WebviewWindow, state: tauri::State<WindowStore>, slot: String) {
    let others = app
        .webview_windows()
        .keys()
        .filter(|l| l.as_str() != "about" && l.as_str() != window.label())
        .count();
    if others == 0 {
        return;
    }
    state.with(&app, |s| {
        if s.remove(&slot).is_some() {
            WindowStore::write(&app, s);
        }
    });
}
