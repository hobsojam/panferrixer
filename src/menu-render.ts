import type { Config } from "./config";
import { defaultChoice, type MenuOption } from "./save";
import { clock } from "./won-render";

/**
 * The chooser on the title and death screens (#136): the saves, then a new game. A save shows
 * how far it got (parts and game time); one from another version shows why it cannot load.
 * Pure drawing: reads its arguments, changes nothing.
 */
export function drawMenu(ctx: CanvasRenderingContext2D, options: readonly MenuOption[], choice: number | undefined, cfg: Config, top: number): void {
  const { width: w } = cfg.canvas;
  const c = cfg.colors;
  const at = choice ?? defaultChoice(options);
  options.forEach((o, i) => {
    const y = top + i * 30;
    const chosen = i === at;
    const color = o.kind === "refused" ? c.panelDim : chosen ? c.panelSelected : c.text;
    drawLine(ctx, `${chosen ? "> " : "  "}${optionText(o, cfg)}`, w / 2, y, 18, color, o.kind === "refused" || chosen ? 1 : 0.7);
  });
  drawLine(ctx, "ARROWS CHOOSE     SPACE CONFIRM     ESC NEW GAME", w / 2, top + options.length * 30 + 18, 13, c.text, 0.7);
}

/** A line of the chooser. */
export function optionText(o: MenuOption, cfg: Config): string {
  if (o.kind === "new") return "NEW GAME";
  if (o.kind === "refused") {
    const name = o.slot === "auto" ? "AUTOSAVE" : "SAVE";
    return o.reason === "version" ? `${name}: FROM ANOTHER VERSION` : `${name}: DAMAGED`;
  }
  const d = o.save.dashboard;
  const name = o.save.kind === "auto" ? "AUTOSAVE" : "SAVE";
  return `LOAD ${name}   PARTS ${d.parts.length}/${cfg.localMap.partCount}   ${clock(d.time)}`;
}

/** Opening the page with saves: continue one, or start afresh. */
export function renderTitle(ctx: CanvasRenderingContext2D, options: readonly MenuOption[], choice: number | undefined, cfg: Config): void {
  const { width: w, height: h } = cfg.canvas;
  const c = cfg.colors;
  ctx.fillStyle = c.background;
  ctx.fillRect(0, 0, w, h);
  drawLine(ctx, "INVESTIGATION IN PROGRESS", w / 2, h * 0.3, 32, c.text, 1);
  drawMenu(ctx, options, choice, cfg, h * 0.48);
  ctx.strokeStyle = c.frame;
  ctx.lineWidth = 4;
  ctx.strokeRect(2, 2, w - 4, h - 4);
}

function drawLine(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, color: string, alpha: number): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;
  ctx.font = `${size}px monospace`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, x, y);
  ctx.restore();
}
