//! Small filesystem / git helpers used by the completion engine.

use serde::Serialize;
use std::collections::BTreeSet;
use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};

#[tauri::command]
pub fn home_dir() -> String {
    std::env::var("HOME").unwrap_or_default()
}

/// Every executable name found on the given PATH.
#[tauri::command]
pub async fn path_commands(path: String) -> Vec<String> {
    let mut set = BTreeSet::new();
    for dir in path.split(':').filter(|d| !d.is_empty()) {
        let Ok(rd) = std::fs::read_dir(dir) else { continue };
        for e in rd.flatten() {
            let name = e.file_name().to_string_lossy().into_owned();
            if set.contains(&name) {
                continue;
            }
            if let Ok(m) = std::fs::metadata(e.path()) {
                if m.is_file() && m.permissions().mode() & 0o111 != 0 {
                    set.insert(name);
                }
            }
        }
    }
    set.into_iter().collect()
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    name: String,
    is_dir: bool,
}

#[tauri::command]
pub async fn list_dir(path: String, dirs_only: bool) -> Vec<Entry> {
    let Ok(rd) = std::fs::read_dir(&path) else { return vec![] };
    let mut out: Vec<Entry> = rd
        .flatten()
        .take(5000)
        .filter_map(|e| {
            let is_dir = std::fs::metadata(e.path()).map(|m| m.is_dir()).unwrap_or(false);
            if dirs_only && !is_dir {
                return None;
            }
            Some(Entry { name: e.file_name().to_string_lossy().into_owned(), is_dir })
        })
        .collect();
    out.sort_by_key(|e| e.name.to_lowercase());
    out
}

/// Reads a zsh history file, most recent first, without duplicates.
#[tauri::command]
pub async fn read_history(path: String) -> Vec<String> {
    let Ok(raw) = std::fs::read(&path) else { return vec![] };
    // zsh "metafies" some bytes: 0x83 followed by (byte ^ 0x20).
    let mut bytes = Vec::with_capacity(raw.len());
    let mut it = raw.into_iter();
    while let Some(b) = it.next() {
        if b == 0x83 {
            if let Some(n) = it.next() {
                bytes.push(n ^ 0x20);
            }
        } else {
            bytes.push(b);
        }
    }
    let text = String::from_utf8_lossy(&bytes);
    let mut entries: Vec<String> = Vec::new();
    let mut current = String::new();
    for line in text.lines() {
        if !current.is_empty() {
            current.push('\n');
        }
        current.push_str(line);
        let trailing = line.chars().rev().take_while(|c| *c == '\\').count();
        if trailing % 2 == 1 {
            current.pop();
            continue; // multi-line command continues
        }
        let mut cmd = current.as_str();
        // Extended history format: ": 1700000000:0;command"
        if cmd.starts_with(": ") {
            if let Some(i) = cmd.find(';') {
                cmd = &cmd[i + 1..];
            }
        }
        let cmd = cmd.trim();
        // bash HISTTIMEFORMAT lines look like "#1700000000"
        let is_bash_timestamp = cmd.len() > 1 && cmd.starts_with('#') && cmd[1..].bytes().all(|b| b.is_ascii_digit());
        if !cmd.is_empty() && !is_bash_timestamp {
            entries.push(cmd.to_string());
        }
        current.clear();
    }
    let mut seen = std::collections::HashSet::new();
    entries
        .into_iter()
        .rev()
        .filter(|e| seen.insert(e.clone()))
        .take(20000)
        .collect()
}

fn find_git_dir(start: &Path) -> Option<PathBuf> {
    let mut dir = Some(start);
    while let Some(d) = dir {
        let candidate = d.join(".git");
        if candidate.is_dir() {
            return Some(candidate);
        }
        if candidate.is_file() {
            let content = std::fs::read_to_string(&candidate).ok()?;
            let rel = content.trim().strip_prefix("gitdir:")?.trim();
            return Some(d.join(rel));
        }
        dir = d.parent();
    }
    None
}

#[tauri::command]
pub async fn git_branch(cwd: String) -> Option<String> {
    let git = find_git_dir(Path::new(&cwd))?;
    let head = std::fs::read_to_string(git.join("HEAD")).ok()?;
    let head = head.trim();
    match head.strip_prefix("ref: refs/heads/") {
        Some(b) => Some(b.to_string()),
        None => Some(head.chars().take(7).collect()),
    }
}

#[tauri::command]
pub async fn git_branches(cwd: String) -> Vec<String> {
    let out = std::process::Command::new("git")
        .args(["for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes"])
        .current_dir(&cwd)
        .output();
    match out {
        Ok(o) if o.status.success() => String::from_utf8_lossy(&o.stdout)
            .lines()
            .filter(|l| !l.ends_with("/HEAD") && !l.is_empty())
            .map(String::from)
            .collect(),
        _ => vec![],
    }
}

#[tauri::command]
pub async fn package_scripts(cwd: String) -> Vec<String> {
    let Ok(text) = std::fs::read_to_string(Path::new(&cwd).join("package.json")) else { return vec![] };
    let Ok(json) = serde_json::from_str::<serde_json::Value>(&text) else { return vec![] };
    json.get("scripts")
        .and_then(|s| s.as_object())
        .map(|o| o.keys().cloned().collect())
        .unwrap_or_default()
}

/// "file", "dir", or None when nothing is at `path`. Used to decide whether text in
/// the terminal is a clickable path.
#[tauri::command]
pub async fn path_kind(path: String) -> Option<&'static str> {
    let m = std::fs::metadata(&path).ok()?;
    Some(if m.is_dir() { "dir" } else { "file" })
}

/// Reads a text file for the Markdown panel (at most 4 MB).
#[tauri::command]
pub async fn read_text_file(path: String) -> Result<String, String> {
    let m = std::fs::metadata(&path).map_err(|e| e.to_string())?;
    if !m.is_file() {
        return Err("not a file".into());
    }
    if m.len() > 4 * 1024 * 1024 {
        return Err("file is too large to preview".into());
    }
    let bytes = std::fs::read(&path).map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&bytes).into_owned())
}

/// Opens a file or folder in its default app (Finder for folders).
#[tauri::command]
pub fn open_path(path: String) -> Result<(), String> {
    if !Path::new(&path).is_absolute() || std::fs::metadata(&path).is_err() {
        return Err("no such file".into());
    }
    std::process::Command::new("open").arg("--").arg(&path).spawn().map(|_| ()).map_err(|e| e.to_string())
}

/// Selects a file or folder in a Finder window.
#[tauri::command]
pub fn reveal_path(path: String) -> Result<(), String> {
    if !Path::new(&path).is_absolute() || std::fs::metadata(&path).is_err() {
        return Err("no such file".into());
    }
    std::process::Command::new("open").arg("-R").arg("--").arg(&path).spawn().map(|_| ()).map_err(|e| e.to_string())
}
