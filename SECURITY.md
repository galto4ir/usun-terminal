# Security

Usun Terminal runs your shell and the programs you start, so security bugs matter.

## Reporting a vulnerability

**Please don't open a public issue for a security problem.** Report it privately instead:

- Use GitHub's [private vulnerability reporting](../../security/advisories/new) on this repository, or
- contact the maintainer through [galto4ir.dev](https://galto4ir.dev).

Please include what you found, how to reproduce it, and which version you used (shown in **Usun Terminal → About**). You'll get a reply within a week. Once it's fixed, you'll be credited in the changelog unless you'd rather not be.

## Supported versions

Only the latest release gets security fixes.

## Especially welcome

- Ways for terminal output (escape sequences, OSC 8 links, Markdown files) to run code or open files without the user clicking.
- Ways for a web page or file to reach the app's Tauri commands.
- Anything that sends data off the Mac. Usun should never do that.
