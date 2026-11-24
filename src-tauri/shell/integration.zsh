# --- Usun Terminal shell integration ---
# OSC 133 marks prompt / command start / command end, and OSC 1337 sends
# cwd, PATH, aliases and the history file to the app. The app draws its own
# prompt in the input editor, so the shell prompt is kept empty.
if [[ -z "$__usun_integrated" ]]; then
  __usun_integrated=1
  autoload -Uz add-zsh-hook
  typeset -gi __usun_running=0

  __usun_precmd() {
    local ret=$?
    if (( __usun_running )); then
      printf '\e]133;D;%s\a' "$ret"
      printf '\n'
    fi
    __usun_running=0
    printf '\e]1337;UsunShell=zsh\a'
    printf '\e]1337;UsunPath=%s\a' "$PATH"
    printf '\e]1337;UsunHistfile=%s\a' "${HISTFILE:-$HOME/.zsh_history}"
    printf '\e]1337;UsunAliases=%s\a' "${(j: :)${(k)aliases}}"
    printf '\e]1337;UsunCwd=%s\a' "$PWD"
    # Line 1: empty header line (the app draws "~/folder (0.04s)" on it).
    # Line 2: the command, in bold (reset in preexec).
    PROMPT=$'%{\e]133;A\a%}\n%{\e[1m%}'
    RPROMPT=''
  }

  __usun_preexec() {
    __usun_running=1
    printf '\e[0m\e]133;C\a'
  }

  add-zsh-hook precmd __usun_precmd
  add-zsh-hook preexec __usun_preexec
  PROMPT_EOL_MARK=''

  # A nested `bash` / `bash -l` gets Usun's bash integration.
  if [[ -n "$USUN_SHELL_DIR" ]]; then
    bash() {
      if [ $# -eq 0 ]; then
        BASH_SILENCE_DEPRECATION_WARNING=1 command bash --rcfile "$USUN_SHELL_DIR/usun-bashrc"
      elif [ $# -eq 1 ] && { [ "$1" = -l ] || [ "$1" = --login ]; }; then
        USUN_BASH_LOGIN=1 BASH_SILENCE_DEPRECATION_WARNING=1 command bash --rcfile "$USUN_SHELL_DIR/usun-bashrc"
      else
        command bash "$@"
      fi
    }
  fi
fi
