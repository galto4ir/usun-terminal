/**
 * Automated stress test. Runs only when the app is started with USUN_STRESS=1
 * (see README). Uses a throwaway profile and writes a JSON report to
 * USUN_STRESS_OUT, then quits.
 */
import { invoke } from "@tauri-apps/api/core";
import { WebviewWindow } from "@tauri-apps/api/webviewWindow";
import { renderStats, type TerminalSession } from "./session";

export interface StressApi {
  newTab(): TerminalSession;
  closeTab(s: TerminalSession): void;
  closeSplitOf(s: TerminalSession): void;
  activate(s: TerminalSession): void;
  splitNew(dir: "row" | "column"): void;
  gridActive(): void;
  active(): TerminalSession | null;
  sessions(): TerminalSession[];
}

interface Phase {
  name: string;
  ms: number;
  maxFrameGapMs: number;
  longFrames: number;
  [k: string]: unknown;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const round = (n: number) => Math.round(n * 10) / 10;
const stats = (xs: number[]) => ({
  avg: round(xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length)),
  max: round(Math.max(0, ...xs)),
});

/** Watches requestAnimationFrame to find UI freezes (frames slower than 50ms). */
class FrameMonitor {
  max = 0;
  long = 0;
  private last = 0;
  private on = false;
  start() {
    this.max = 0;
    this.long = 0;
    this.on = true;
    this.last = performance.now();
    const tick = (t: number) => {
      if (!this.on) return;
      const gap = t - this.last;
      this.last = t;
      if (gap > this.max) this.max = gap;
      if (gap > 50) this.long++;
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  stop() {
    this.on = false;
  }
}

function screenTail(s: TerminalSession) {
  const b = s.term.buffer.active;
  const lines: string[] = [];
  for (let i = Math.max(0, b.length - 12); i < b.length; i++) lines.push(b.getLine(i)?.translateToString(true) ?? "");
  return lines.join("\n").trim().slice(-600);
}

async function waitIdle(s: TerminalSession, timeout = 15000) {
  const t0 = performance.now();
  while (s.state !== "idle") {
    if (performance.now() - t0 > timeout)
      throw new Error(`timeout waiting for prompt (state=${s.state}, cwd=${s.cwd || "?"}) screen:\n${screenTail(s)}`);
    await sleep(10);
  }
}

export async function runStress(api: StressApi) {
  const report = {
    started: new Date().toISOString(),
    phases: [] as Phase[],
    checks: {} as Record<string, unknown>,
    errors: [] as string[],
    renderer: renderStats,
  };
  window.addEventListener("error", (e) => report.errors.push(`error: ${e.message}`));
  window.addEventListener("unhandledrejection", (e) => report.errors.push(`rejection: ${String(e.reason)}`));
  const mon = new FrameMonitor();
  const ptyCount = () => invoke<number>("pty_count");

  const flush = (now: string) =>
    invoke("write_stress_report", { json: JSON.stringify({ ...report, now }, null, 2) }).catch(() => {});

  async function phase(name: string, fn: () => Promise<Record<string, unknown> | void>) {
    await flush(`running: ${name}`);
    mon.start();
    const t0 = performance.now();
    let extra: Record<string, unknown> | void = undefined;
    try {
      extra = await fn();
    } catch (e) {
      report.errors.push(`${name}: ${e}`);
    }
    const ms = performance.now() - t0;
    await frame();
    await frame();
    mon.stop();
    report.phases.push({ name, ms: round(ms), maxFrameGapMs: round(mon.max), longFrames: mon.long, ...(extra || {}) });
  }

  await flush("waiting for the first shell");
  const first = api.active()!;
  await waitIdle(first);
  const mode = await invoke<string>("stress_mode");
  if (mode === "exit" || mode === "windows-exit" || mode.startsWith("windows-close-exit")) {
    if (mode !== "exit") {
      await invoke("new_window", { profile: null });
      await sleep(3000);
    }
    if (mode.startsWith("windows-close-exit")) {
      for (const w of (await WebviewWindow.getAll()).filter((w) => w.label.startsWith("win-"))) await w.close();
      if (mode === "windows-close-exit") await sleep(1500);
    }
    await flush("quick exit test: calling exit_app");
    await invoke("exit_app");
    return;
  }
  report.checks.ptyAtStart = await ptyCount();

  const N = 20;
  const tabs: TerminalSession[] = [];

  await phase(`open ${N} tabs`, async () => {
    const per: number[] = [];
    for (let i = 0; i < N; i++) {
      const t = performance.now();
      tabs.push(api.newTab());
      per.push(performance.now() - t);
      await frame();
    }
    return { perTabMs: stats(per) };
  });

  await phase(`${N} shells ready (first prompt)`, async () => {
    await Promise.all(tabs.map((s) => waitIdle(s)));
  });
  report.checks.ptyAfterOpen = await ptyCount();
  report.checks.ptyAfterOpenExpected = N + 1;

  await phase(`switch through ${N} tabs`, async () => {
    const per: number[] = [];
    for (const s of tabs) {
      const t = performance.now();
      api.activate(s);
      await frame();
      per.push(performance.now() - t);
    }
    return { perSwitchMs: stats(per) };
  });

  await phase(`run a command in all ${N} tabs`, async () => {
    tabs.forEach((s, i) => s.run(`echo stress-${i} && ls -la /usr/bin | head -40`));
    await Promise.all(tabs.map((s) => waitIdle(s)));
  });

  await phase("heavy output: seq 1 200000", async () => {
    const s = tabs[0];
    api.activate(s);
    await frame();
    s.run("seq 1 200000");
    await sleep(50);
    await waitIdle(s, 120000);
  });

  await phase(`close ${N} tabs one by one`, async () => {
    const per: number[] = [];
    for (const s of tabs) {
      const t = performance.now();
      api.closeTab(s);
      per.push(performance.now() - t);
      await frame();
    }
    return { perCloseMs: stats(per) };
  });
  await sleep(800);
  report.checks.ptyAfterClose = await ptyCount();
  report.checks.ptyAfterCloseExpected = 1;

  await phase("churn: open + close 30×", async () => {
    for (let i = 0; i < 30; i++) {
      const s = api.newTab();
      await frame();
      api.closeTab(s);
      await frame();
    }
  });

  await phase("churn with ready shells: 10× open, wait for prompt, close", async () => {
    for (let i = 0; i < 10; i++) {
      const s = api.newTab();
      await waitIdle(s);
      api.closeTab(s);
      await frame();
    }
  });
  await sleep(800);
  report.checks.ptyAfterChurn = await ptyCount();

  const splitTabs: TerminalSession[] = [];
  await phase("splits: 5 tabs × 4 terminals in a 2×2 grid", async () => {
    for (let i = 0; i < 5; i++) {
      splitTabs.push(api.newTab());
      api.splitNew("row");
      api.splitNew("row");
      api.splitNew("row");
      api.gridActive();
      await frame();
    }
    await Promise.all(api.sessions().map((s) => waitIdle(s)));
  });
  report.checks.ptyWithSplits = await ptyCount();
  report.checks.ptyWithSplitsExpected = 21;

  await phase("switch between split tabs 20×", async () => {
    const per: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t = performance.now();
      api.activate(splitTabs[i % splitTabs.length]);
      await frame();
      per.push(performance.now() - t);
    }
    return { perSwitchMs: stats(per) };
  });

  await phase("close 5 split tabs", async () => {
    const per: number[] = [];
    for (const s of splitTabs) {
      const t = performance.now();
      api.closeSplitOf(s);
      per.push(performance.now() - t);
      await frame();
    }
    return { perCloseMs: stats(per) };
  });
  await sleep(1000);
  report.checks.ptyAtEnd = await ptyCount();
  report.checks.ptyAtEndExpected = 1;
  report.checks.sessionsAtEnd = api.sessions().length;

  // ⌘N path: open extra windows, check their shells start, close them, check cleanup.
  if (mode !== "full-nowin") await phase("multi-window: open 3 windows, then close them", async () => {
    const before = await ptyCount();
    for (let i = 0; i < 3; i++) await invoke("new_window", { profile: null });
    const t0 = performance.now();
    while ((await ptyCount()) < before + 3) {
      if (performance.now() - t0 > 20000) throw new Error("extra windows did not start their shells");
      await sleep(100);
    }
    const opened = await ptyCount();
    const wins = (await WebviewWindow.getAll()).filter((w) => w.label.startsWith("win-"));
    for (const w of wins) await w.close();
    const t1 = performance.now();
    while ((await ptyCount()) > before) {
      if (performance.now() - t1 > 10000) break;
      await sleep(100);
    }
    return { windowsClosed: wins.length, ptyWithWindows: opened, ptyAfterClosingWindows: await ptyCount(), expectedAfter: before };
  });

  await invoke("write_stress_report", { json: JSON.stringify(report, null, 2) });
  await invoke("exit_app");
}
