# --- Usun Terminal: bash integration ---
# Started as `bash --rcfile <this file>`. Loads the user's own startup files first,
# then reports prompt / command start / exit code (OSC 133) and cwd, PATH,
# aliases and the history file (OSC 1337) to the app. Works with bash 3.2+.

if [ -n "$USUN_BASH_LOGIN" ]; then
  unset USUN_BASH_LOGIN
  [ -f /etc/profile ] && . /etc/profile
  if [ -f ~/.bash_profile ]; then . ~/.bash_profile
  elif [ -f ~/.bash_login ]; then . ~/.bash_login
  elif [ -f ~/.profile ]; then . ~/.profile
  fi
else
  [ -f ~/.bashrc ] && . ~/.bashrc
fi

if [ -z "$__usun_integrated" ]; then
  __usun_integrated=1
  __usun_running=0
  __usun_at_prompt=0

  __usun_precmd() {
    local ret=$?
    if [ "$__usun_running" = 1 ]; then printf '\033]133;D;%s\007\n' "$ret"; fi
    __usun_running=0
    local a
    a=$(compgen -a)
    printf '\033]1337;UsunShell=bash\007'
    printf '\033]1337;UsunPath=%s\007' "$PATH"
    printf '\033]1337;UsunHistfile=%s\007' "${HISTFILE:-$HOME/.bash_history}"
    printf '\033]1337;UsunAliases=%s\007' "${a//$'\n'/ }"
    printf '\033]1337;UsunCwd=%s\007' "$PWD"
  }

  # Runs last in PROMPT_COMMAND: empty header line, then the command in bold.
  __usun_ps1() {
    PS1='\[\033]133;A\007\]\n\[\033[1m\]'
    __usun_at_prompt=1
  }

  # bash has no preexec hook; the DEBUG trap runs before each command.
  __usun_preexec() {
    [ "$__usun_at_prompt" = 1 ] || return 0
    case "$BASH_COMMAND" in __usun_*) return 0 ;; esac
    __usun_at_prompt=0
    __usun_running=1
    printf '\033[0m\033]133;C\007'
  }

  PROMPT_COMMAND="__usun_precmd${PROMPT_COMMAND:+; $PROMPT_COMMAND}; __usun_ps1"
  trap '__usun_preexec' DEBUG

  # A nested `bash` / `bash -l` keeps the integration too.
  if [ -n "$USUN_SHELL_DIR" ]; then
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
