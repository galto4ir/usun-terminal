// Prints like Claude Code / Ink: synchronized frames, an input box that is erased and
// redrawn in place, and full clear-and-reprint redraws (ESC[2J ESC[3J ESC[H).
const out = (s) => process.stdout.write(s);
const BSU = "\x1b[?2026h", ESU = "\x1b[?2026l";
const eraseLines = (n) => {
  let s = "";
  for (let i = 0; i < n; i++) s += "\x1b[2K" + (i < n - 1 ? "\x1b[1A" : "");
  return n ? s + "\x1b[G" : "";
};
const box = (h, i) => {
  const w = 40;
  const rows = ["╭" + "─".repeat(w) + "╮"];
  for (let r = 0; r < h - 2; r++) rows.push("│ " + (r === 0 ? `✻ Thinking… ${i}` : "").padEnd(w - 1) + "│");
  rows.push("╰" + "─".repeat(w) + "╯");
  return rows;
};
const mode = process.argv[2];

if (mode === "box") {
  out("Welcome to fake Claude\n");
  let prev = 0, i = 0;
  const t = setInterval(() => {
    const lines = box(3 + (i % 5), i);
    // Like Ink, split the frame in two writes so a terminal can see it half-drawn.
    const frame = BSU + eraseLines(prev) + lines.join("\n") + "\n";
    const cut = Math.floor(frame.length / 2);
    out(frame.slice(0, cut));
    setTimeout(() => out(frame.slice(cut) + ESU), 4);
    prev = lines.length + 1;
    if (++i > 70) { clearInterval(t); setTimeout(() => process.exit(0), 20); }
  }, 30);
} else if (mode === "redraw") {
  const transcript = Array.from({ length: 150 }, (_, i) => `transcript line ${i}`);
  out(transcript.join("\n") + "\n");
  let i = 0;
  const t = setInterval(() => {
    transcript.push(`transcript line ${transcript.length}`);
    out(BSU + "\x1b[2J\x1b[3J\x1b[H" + transcript.join("\n") + "\n" + box(4, i).join("\n") + "\n" + ESU);
    if (++i > 40) { clearInterval(t); setTimeout(() => process.exit(0), 20); }
  }, 80);
}
