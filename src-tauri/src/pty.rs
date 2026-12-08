use crate::shell::ShellDir;
use portable_pty::{native_pty_system, ChildKiller, CommandBuilder, MasterPty, PtySize};
use serde::Serialize;
use std::collections::HashMap;
use std::io::{Read, Write};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::Mutex;
use tauri::{ipc::Channel, State};

struct Session {
    /// Label of the window that owns this shell (closed with the window).
    window: String,
    master: Box<dyn MasterPty + Send>,
    writer: Box<dyn Write + Send>,
    killer: Box<dyn ChildKiller + Send + Sync>,
    /// The shell's pid; anything else in the pty's foreground is a running program.
    shell_pid: Option<u32>,
}

/// Shells don't count as running programs (a nested `bash` sitting at its prompt).
const SHELLS: [&str; 7] = ["zsh", "bash", "sh", "fish", "dash", "tcsh", "login"];

impl Session {
    /// Name of the program running in the foreground of this shell, if any.
    fn busy(&self) -> Option<String> {
        let pg = self.master.process_group_leader()?;
        if pg <= 0 || Some(pg as u32) == self.shell_pid {
            return None;
        }
        let out = std::process::Command::new("/bin/ps").args(["-o", "comm=", "-p", &pg.to_string()]).output().ok()?;
        let comm = String::from_utf8_lossy(&out.stdout).trim().to_string();
        if comm.is_empty() {
            return None; // already gone
        }
        let name = comm.rsplit('/').next().unwrap_or(&comm).trim_start_matches('-').to_string();
        if SHELLS.contains(&name.as_str()) {
            return None;
        }
        Some(name)
    }
}

#[derive(Default)]
pub struct PtyState {
    sessions: Mutex<HashMap<u32, Session>>,
    next_id: AtomicU32,
}

impl PtyState {
    /// Programs still running in any shell, as (window label, program name).
    pub fn busy_all(&self) -> Vec<(String, String)> {
        let sessions = self.sessions.lock().unwrap();
        sessions.values().filter_map(|s| s.busy().map(|n| (s.window.clone(), n))).collect()
    }

    /// Stop every shell that belongs to a window (called when the window closes).
    pub fn kill_window(&self, label: &str) {
        let mut sessions = self.sessions.lock().unwrap();
        let ids: Vec<u32> = sessions.iter().filter(|(_, s)| s.window == label).map(|(id, _)| *id).collect();
        for id in ids {
            if let Some(mut s) = sessions.remove(&id) {
                std::thread::spawn(move || {
                    let _ = s.killer.kill();
                    drop(s);
                });
            }
        }
    }
}

#[derive(Clone, Serialize)]
#[serde(tag = "type", rename_all = "lowercase")]
pub enum PtyEvent {
    Data { data: String },
    Exit { code: Option<u32> },
}

/// Newest bash available: Homebrew's bash 5 if installed, else macOS's /bin/bash.
fn find_bash() -> String {
    ["/opt/homebrew/bin/bash", "/usr/local/bin/bash", "/bin/bash"]
        .iter()
        .find(|p| std::path::Path::new(p).exists())
        .unwrap_or(&"/bin/bash")
        .to_string()
}

fn user_shell() -> String {
    std::env::var("SHELL")
        .ok()
        .filter(|s| s.ends_with("zsh"))
        .unwrap_or_else(|| "/bin/zsh".into())
}

#[tauri::command]
pub fn pty_spawn(
    window: tauri::Window,
    state: State<'_, PtyState>,
    shell_dir: State<'_, ShellDir>,
    cols: u16,
    rows: u16,
    cwd: Option<String>,
    env: Option<HashMap<String, String>>,
    shell: Option<String>,
    on_event: Channel<PtyEvent>,
) -> Result<u32, String> {
    let size = PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 };
    let pair = native_pty_system().openpty(size).map_err(|e| e.to_string())?;

    let bash = shell.as_deref() == Some("bash");
    let mut cmd = if bash {
        let mut c = CommandBuilder::new(find_bash());
        c.arg("--rcfile");
        c.arg(shell_dir.0.join("usun-bashrc"));
        c.env("USUN_BASH_LOGIN", "1"); // load profile files like a login shell
        c.env("BASH_SILENCE_DEPRECATION_WARNING", "1");
        c
    } else {
        let mut c = CommandBuilder::new(user_shell());
        c.arg("-l");
        c
    };
    let home = std::env::var("HOME").unwrap_or_else(|_| "/".into());
    let dir = cwd.filter(|d| std::path::Path::new(d).is_dir()).unwrap_or(home);
    cmd.cwd(dir);
    cmd.env("TERM", "xterm-256color");
    cmd.env("COLORTERM", "truecolor");
    cmd.env("TERM_PROGRAM", "UsunTerminal");
    cmd.env("TERM_PROGRAM_VERSION", env!("CARGO_PKG_VERSION"));
    if std::env::var("LANG").is_err() {
        cmd.env("LANG", "en_US.UTF-8");
    }
    if let Ok(z) = std::env::var("ZDOTDIR") {
        cmd.env("USUN_ORIG_ZDOTDIR", z);
    }
    // Session markers a parent Claude Code sets (when Usun itself was started from it).
    // Passed on, they make `claude` in our shells think it's a sub-session of that one.
    for k in [
        "CLAUDECODE", "CLAUDE_PID", "CLAUDE_EFFORT",
        "CLAUDE_CODE_ENTRYPOINT", "CLAUDE_CODE_EXECPATH", "CLAUDE_CODE_VERSION",
        "CLAUDE_CODE_SESSION_ID", "CLAUDE_CODE_SESSION_ATTENDED", "CLAUDE_CODE_CHILD_SESSION",
        "CLAUDE_CODE_CHILD_NOTES_DIR", "CLAUDE_CODE_MESSAGING_SOCKET", "CLAUDE_CODE_MESSAGING_TOKEN",
        "CLAUDE_CODE_SSE_PORT",
    ] {
        cmd.env_remove(k);
    }
    // Profile variables (ZDOTDIR stays ours so the integration still loads).
    for (k, v) in env.unwrap_or_default() {
        if !k.is_empty() && k != "ZDOTDIR" {
            cmd.env(k, v);
        }
    }
    cmd.env("ZDOTDIR", &shell_dir.0);
    cmd.env("USUN_SHELL_DIR", &shell_dir.0);

    let mut child = pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;
    drop(pair.slave); // so reads hit EOF when the shell exits
    let killer = child.clone_killer();
    let shell_pid = child.process_id();
    let mut reader = pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pair.master.take_writer().map_err(|e| e.to_string())?;

    let id = state.next_id.fetch_add(1, Ordering::SeqCst) + 1;
    state
        .sessions
        .lock()
        .unwrap()
        .insert(id, Session { window: window.label().to_string(), master: pair.master, writer, killer, shell_pid });

    std::thread::spawn(move || {
        let mut buf = [0u8; 16384];
        let mut pending: Vec<u8> = Vec::new();
        loop {
            match reader.read(&mut buf) {
                Ok(0) | Err(_) => break,
                Ok(n) => {
                    pending.extend_from_slice(&buf[..n]);
                    // Only send complete UTF-8; keep a split multi-byte char for the next read.
                    let upto = match std::str::from_utf8(&pending) {
                        Ok(_) => pending.len(),
                        Err(e) if e.error_len().is_none() => e.valid_up_to(),
                        Err(_) => pending.len(),
                    };
                    if upto > 0 {
                        let chunk: Vec<u8> = pending.drain(..upto).collect();
                        let data = String::from_utf8_lossy(&chunk).into_owned();
                        if on_event.send(PtyEvent::Data { data }).is_err() {
                            break;
                        }
                    }
                }
            }
        }
        let code = child.wait().ok().map(|s| s.exit_code());
        let _ = on_event.send(PtyEvent::Exit { code });
    });

    Ok(id)
}

#[tauri::command]
pub fn pty_write(state: State<'_, PtyState>, id: u32, data: String) -> Result<(), String> {
    let mut sessions = state.sessions.lock().unwrap();
    let s = sessions.get_mut(&id).ok_or("no such session")?;
    s.writer.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
    s.writer.flush().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn pty_resize(state: State<'_, PtyState>, id: u32, cols: u16, rows: u16) -> Result<(), String> {
    let sessions = state.sessions.lock().unwrap();
    let s = sessions.get(&id).ok_or("no such session")?;
    s.master
        .resize(PtySize { rows: rows.max(2), cols: cols.max(10), pixel_width: 0, pixel_height: 0 })
        .map_err(|e| e.to_string())
}

/// Stop a shell. Returns at once; the kill and pty cleanup happen on a background thread.
#[tauri::command]
pub fn pty_kill(state: State<'_, PtyState>, id: u32) {
    let session = state.sessions.lock().unwrap().remove(&id);
    if let Some(mut s) = session {
        std::thread::spawn(move || {
            let _ = s.killer.kill();
            drop(s);
        });
    }
}

/// The program running in the foreground of a shell (None when it's at a prompt).
/// Used to ask before closing a tab or window that would stop it.
#[tauri::command]
pub fn pty_busy(state: State<'_, PtyState>, id: u32) -> Option<String> {
    state.sessions.lock().unwrap().get(&id).and_then(|s| s.busy())
}

/// Number of live shell sessions (used by the stress test to detect leaks).
#[tauri::command]
pub fn pty_count(state: State<'_, PtyState>) -> usize {
    state.sessions.lock().unwrap().len()
}
