import type { RunSummary } from "./app";
import type { Config } from "./config";

/**
 * The ending (#128, decided, author): the assessor is destroyed and the installation goes still.
 * The hint is that the place was a proving ground and the robot, the PROTOTYPE of its name bar,
 * was what it was testing: the parts complete it and the assessor was its examiner. It says what
 * the robot is, never who built the installation (design-notes 4.13).
 *
 * In order: the last signal types out as the decoder's lines do, then PROTOTYPE ACCEPTED fades in,
 * then the run's summary, then the prompt. Pure drawing: reads its arguments, changes nothing.
 */
export const WON_TIMINGS = { signalAt: 0.6, acceptedAt: 2.8, silentAt: 4, summaryAt: 5 } as const;

export const LAST_SIGNAL = "ALL NETWORKS: ASSESSMENT COMPLETE";

export function renderWon(ctx: CanvasRenderingContext2D, elapsed: number, summary: RunSummary, cfg: Config): void {
  const { width: w, height: h } = cfg.canvas;
  const c = cfg.colors;
  const at = WON_TIMINGS;
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, w, h);

  const typed = Math.max(0, Math.floor((elapsed - at.signalAt) * cfg.decoder.charsPerSecond));
  // Typed from a fixed left edge, where the whole line will sit centred, so it does not slide.
  ctx.font = "18px monospace";
  const left = w / 2 - ctx.measureText(LAST_SIGNAL).width / 2;
  drawText(ctx, LAST_SIGNAL.slice(0, typed), left, h * 0.3, 18, c.text, 1, "left");
  drawText(ctx, "PROTOTYPE ACCEPTED", w / 2, h * 0.43, 48, c.text, fadeIn(elapsed, at.acceptedAt, 1.2));
  drawText(ctx, "THE INSTALLATION FALLS SILENT", w / 2, h * 0.43 + 44, 16, c.panelDim, fadeIn(elapsed, at.silentAt, 1));

  const lines = summaryLines(summary);
  lines.forEach((line, i) => drawText(ctx, line, w / 2, h * 0.64 + i * 26, 16, c.text, 0.8 * fadeIn(elapsed, at.summaryAt + i * 0.3, 0.6)));

  if (elapsed >= cfg.victory.restartAfterSeconds) {
    drawText(ctx, "PRESS SPACE TO START AGAIN", w / 2, h - 36, 18, c.text, 1);
  }

  ctx.strokeStyle = c.frame;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
}

/** The summary's lines: time taken, machines destroyed, missiles fired. */
export function summaryLines(summary: RunSummary): string[] {
  return [`TIME ${clock(summary.seconds)}`, `MACHINES DESTROYED ${summary.machinesDestroyed}`, `MISSILES FIRED ${summary.missilesFired}`];
}

/** Game time as M:SS, or H:MM:SS from an hour. */
export function clock(seconds: number): string {
  const total = Math.floor(seconds);
  const s = total % 60;
  const m = Math.floor(total / 60) % 60;
  const hours = Math.floor(total / 3600);
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0 ? `${hours}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}

function fadeIn(elapsed: number, start: number, over: number): number {
  return Math.max(0, Math.min(1, (elapsed - start) / over));
}

function drawText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, alpha: number, align: CanvasTextAlign = "center"): void {
  if (alpha <= 0 || text === "") return;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = `${size}px monospace`;
  ctx.textAlign = align;
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
  ctx.restore();
}
