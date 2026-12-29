import type { ReceiptFacts } from "./bank-history";

/** Breaks a value over as many lines as it needs, splitting a long unbroken reference too. */
function wrap(ctx: CanvasRenderingContext2D, text: string, max: number): string[] {
  const out: string[] = [];
  let line = "";
  const push = (word: string) => {
    const next = line ? `${line} ${word}` : word;
    if (ctx.measureText(next).width <= max) { line = next; return; }
    if (line) { out.push(line); line = ""; }
    let rest = word;
    while (ctx.measureText(rest).width > max && rest.length > 1) {
      let n = rest.length - 1;
      while (n > 1 && ctx.measureText(rest.slice(0, n)).width > max) n -= 1;
      out.push(rest.slice(0, n)); rest = rest.slice(n);
    }
    line = rest;
  };
  for (const w of text.split(/\s+/).filter(Boolean)) push(w);
  if (line) out.push(line);
  return out.length ? out : [""];
}

const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";

/** A receipt as a picture, drawn in the customer's own browser from what is already on their screen. Browser only. */
export async function receiptImage(f: ReceiptFacts, color: string | null): Promise<Blob> {
  const W = 1080, PAD = 80, canvas = document.createElement("canvas"), ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("no canvas");
  const valueFont = `600 34px ${FONT}`, labelFont = `400 30px ${FONT}`, valueMax = W - PAD * 2 - 300;
  ctx.font = valueFont;
  const rows = f.rows.map(([k, v]) => ({ k, lines: wrap(ctx, v, valueMax) }));
  const rowH = (n: number) => 56 + n * 46;
  const H = 24 + 96 + 60 + 70 + 150 + 80 + rows.reduce((s, r) => s + rowH(r.lines.length), 0) + 150;
  canvas.width = W; canvas.height = H;
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = color && /^#[0-9a-f]{6}$/i.test(color) ? color : "#111827"; ctx.fillRect(0, 0, W, 24);
  ctx.textBaseline = "alphabetic";
  let y = 24 + 96;
  ctx.fillStyle = "#111827"; ctx.font = `800 46px ${FONT}`; ctx.textAlign = "left";
  ctx.fillText(wrap(ctx, f.business, W - PAD * 2)[0] ?? "", PAD, y);
  y += 60; ctx.fillStyle = "#6b7280"; ctx.font = `500 30px ${FONT}`; ctx.fillText("Payment receipt", PAD, y);
  y += 70 + 90; ctx.textAlign = "center"; ctx.fillStyle = f.credit ? "#15803d" : "#111827";
  let size = 96; ctx.font = `800 ${size}px ${FONT}`;
  while (ctx.measureText(f.amount).width > W - PAD * 2 && size > 48) { size -= 6; ctx.font = `800 ${size}px ${FONT}`; }
  ctx.fillText(f.amount, W / 2, y);
  y += 60; ctx.fillStyle = "#6b7280"; ctx.font = `600 32px ${FONT}`; ctx.fillText(f.status, W / 2, y);
  y += 80;
  for (const r of rows) {
    ctx.strokeStyle = "#e5e7eb"; ctx.lineWidth = 2; ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
    ctx.textAlign = "left"; ctx.fillStyle = "#6b7280"; ctx.font = labelFont; ctx.fillText(r.k, PAD, y + 62);
    ctx.textAlign = "right"; ctx.fillStyle = "#111827"; ctx.font = valueFont;
    r.lines.forEach((l, i) => ctx.fillText(l, W - PAD, y + 62 + i * 46));
    y += rowH(r.lines.length);
  }
  ctx.strokeStyle = "#e5e7eb"; ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke();
  ctx.textAlign = "center"; ctx.fillStyle = "#9ca3af"; ctx.font = `400 26px ${FONT}`;
  ctx.fillText(`Made on ${new Date().toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Lagos" })}`, W / 2, y + 80);
  return new Promise((done, fail) => canvas.toBlob((b) => (b ? done(b) : fail(new Error("no picture"))), "image/png"));
}
