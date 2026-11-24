# /etc/zshrc set HISTFILE relative to our ZDOTDIR; point it back at the user's.
[[ "$HISTFILE" == "$__usun_zdotdir/.zsh_history" ]] && HISTFILE="$__usun_user_zdotdir/.zsh_history"
ZDOTDIR="$__usun_user_zdotdir"
[[ -f "$ZDOTDIR/.zshrc" ]] && source "$ZDOTDIR/.zshrc"
source "$__usun_zdotdir/usun-integration.zsh"
# Keep ZDOTDIR pointing at Usun's folder (exported), so shells started from this
# one, like `zsh` or `exec zsh`, load the integration too. Each of those still
# loads the user's own dotfiles first (see .zshenv).
ZDOTDIR="$__usun_zdotdir"
