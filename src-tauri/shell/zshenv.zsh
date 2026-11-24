# Usun Terminal: load the user's .zshenv, then keep our ZDOTDIR so our .zshrc runs.
__usun_zdotdir="$ZDOTDIR"
ZDOTDIR="${USUN_ORIG_ZDOTDIR:-$HOME}"
[[ -f "$ZDOTDIR/.zshenv" ]] && source "$ZDOTDIR/.zshenv"
__usun_user_zdotdir="$ZDOTDIR"
ZDOTDIR="$__usun_zdotdir"
