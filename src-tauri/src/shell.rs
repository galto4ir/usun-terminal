//! Installs the zsh integration files. zsh is started with ZDOTDIR pointing at
//! this folder; each file loads the user's real dotfile, then adds our hooks.

use std::path::PathBuf;
use tauri::{AppHandle, Manager};

pub struct ShellDir(pub PathBuf);

const FILES: &[(&str, &str)] = &[
    (".zshenv", include_str!("../shell/zshenv.zsh")),
    (".zprofile", include_str!("../shell/zprofile.zsh")),
    (".zshrc", include_str!("../shell/zshrc.zsh")),
    (".zlogin", include_str!("../shell/zlogin.zsh")),
    (".zlogout", include_str!("../shell/zlogout.zsh")),
    ("usun-integration.zsh", include_str!("../shell/integration.zsh")),
    ("usun-bashrc", include_str!("../shell/bashrc.bash")),
];

pub fn install(app: &AppHandle) -> Result<PathBuf, Box<dyn std::error::Error>> {
    let dir = app.path().app_data_dir()?.join("shell").join("zsh");
    std::fs::create_dir_all(&dir)?;
    for (name, body) in FILES {
        std::fs::write(dir.join(name), body)?;
    }
    Ok(dir)
}
