/**
 * Quarter's invoice as a PDF, drawn by hand so it carries Quarter's own look (the black Qtr mark, the big figure
 * on a black card, quiet grey rows) and needs no library on the server. Pure: the same invoice always gives the
 * same bytes. Text is Helvetica, which every PDF reader has, so nothing is embedded.
 */
export type InvoiceDoc = {
  number: string; issued: string; status: "open" | "paid"; paidOn?: string | null;
  billedTo: { name: string; lines: string[] };
  items: { title: string; detail?: string; amount: string }[];
  total: string; payUrl: string; currencyLabel?: string;
};

// Helvetica and Helvetica-Bold advance widths for characters 32 to 126, in thousandths of the font size.
const REGULAR = [278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 278, 278, 584, 584, 584, 556, 1015, 667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 278, 278, 278, 469, 556, 333, 556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722, 500, 500, 500, 334, 260, 334, 584];
const BOLD = [278, 333, 474, 556, 556, 889, 722, 238, 333, 333, 389, 584, 278, 333, 278, 278, 556, 556, 556, 556, 556, 556, 556, 556, 556, 556, 333, 333, 584, 584, 584, 611, 975, 722, 722, 722, 722, 667, 611, 778, 722, 278, 556, 722, 611, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944, 667, 667, 611, 333, 278, 333, 584, 556, 333, 556, 611, 556, 611, 556, 333, 611, 611, 278, 278, 556, 278, 889, 611, 611, 611, 611, 389, 556, 333, 611, 556, 778, 556, 556, 500, 389, 280, 389, 584];

/** Text a PDF's built-in fonts can show: plain Latin letters, with anything else replaced so nothing breaks. */
export function plain(text: string): string {
  return text.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[\u2018\u2019]/g, "'").replace(/[\u201c\u201d]/g, '"').replace(/[\u2013\u2014]/g, "-").replace(/[^\x20-\x7e]/g, "?");
}
export const textWidth = (text: string, size: number, bold: boolean) => {
  let w = 0;
  for (let i = 0; i < text.length; i++) w += (bold ? BOLD : REGULAR)[text.charCodeAt(i) - 32] ?? 556;
  return (w * size) / 1000;
};
const width = textWidth;
/** Cuts text to fit a width, ending in three dots when it had to be cut. */
function fit(text: string, size: number, bold: boolean, max: number): string {
  if (width(text, size, bold) <= max) return text;
  let cut = text;
  while (cut.length > 1 && width(`${cut}...`, size, bold) > max) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}...`;
}
const n = (v: number) => (Math.round(v * 100) / 100).toString();

const W = 595, H = 842, LEFT = 48, RIGHT = W - 48;
type Rgb = readonly [number, number, number];
const INK: Rgb = [0.114, 0.114, 0.122], SOFT: Rgb = [0.431, 0.431, 0.451], LINE: Rgb = [0.91, 0.91, 0.93], PANEL: Rgb = [0.961, 0.961, 0.969], BLACK: Rgb = [0, 0, 0], WHITE: Rgb = [1, 1, 1], GREEN: Rgb = [0.384, 0.851, 0.545], AMBER: Rgb = [1, 0.702, 0.251];

/** Builds the invoice. `top` measurements run down from the top of the page, as a person reads it. */
export function invoicePdf(doc: InvoiceDoc): Uint8Array {
  const ops: string[] = [];
  const fill = (c: Rgb) => ops.push(`${n(c[0])} ${n(c[1])} ${n(c[2])} rg`);
  const say = (raw: string, x: number, top: number, size: number, o: { bold?: boolean; color?: Rgb; align?: "right"; max?: number } = {}) => {
    const bold = o.bold === true;
    const text = o.max ? fit(plain(raw), size, bold, o.max) : plain(raw);
    const at = o.align === "right" ? x - width(text, size, bold) : x;
    fill(o.color ?? INK);
    ops.push(`BT /${bold ? "F2" : "F1"} ${n(size)} Tf ${n(at)} ${n(H - top)} Td (${text.replace(/([\\()])/g, "\\$1")}) Tj ET`);
    return width(text, size, bold);
  };
  /** A filled box with rounded corners. */
  const box = (x: number, top: number, w: number, h: number, r: number, color: Rgb) => {
    const y = H - top - h, k = r * 0.5523;
    fill(color);
    ops.push([
      `${n(x + r)} ${n(y)} m`, `${n(x + w - r)} ${n(y)} l`, `${n(x + w - r + k)} ${n(y)} ${n(x + w)} ${n(y + r - k)} ${n(x + w)} ${n(y + r)} c`,
      `${n(x + w)} ${n(y + h - r)} l`, `${n(x + w)} ${n(y + h - r + k)} ${n(x + w - r + k)} ${n(y + h)} ${n(x + w - r)} ${n(y + h)} c`,
      `${n(x + r)} ${n(y + h)} l`, `${n(x + r - k)} ${n(y + h)} ${n(x)} ${n(y + h - r + k)} ${n(x)} ${n(y + h - r)} c`,
      `${n(x)} ${n(y + r)} l`, `${n(x)} ${n(y + r - k)} ${n(x + r - k)} ${n(y)} ${n(x + r)} ${n(y)} c`, "f",
    ].join(" "));
  };
  const rule = (top: number) => { fill(LINE); ops.push(`${n(LEFT)} ${n(H - top)} ${n(RIGHT - LEFT)} 0.8 re f`); };
  const label = (text: string, x: number, top: number, align?: "right") => say(text.toUpperCase(), x, top, 8.5, { bold: true, color: SOFT, ...(align ? { align } : {}) });

  // Quarter's mark and name, and what this page is.
  box(LEFT, 46, 42, 42, 11, BLACK);
  say("Qtr", LEFT + 21 - width("Qtr", 15, true) / 2, 72.5, 15, { bold: true, color: WHITE });
  say("Quarter", LEFT + 54, 74, 21, { bold: true });
  say("Invoice", RIGHT, 72, 28, { bold: true, align: "right" });
  say(doc.number, RIGHT, 92, 11, { color: SOFT, align: "right" });

  // Who it is from, and who it is for.
  label("From", LEFT, 148);
  say("HashIT App Limited", LEFT, 166, 12, { bold: true });
  ["Trading as Quarter", "Enugu State, Nigeria", "hello@usequarter.com"].forEach((line, i) => say(line, LEFT, 183 + i * 15, 10.5, { color: SOFT }));
  label("Billed to", 320, 148);
  say(doc.billedTo.name, 320, 166, 12, { bold: true, max: RIGHT - 320 });
  doc.billedTo.lines.slice(0, 3).forEach((line, i) => say(line, 320, 183 + i * 15, 10.5, { color: SOFT, max: RIGHT - 320 }));

  // The dates, on a quiet grey card.
  box(LEFT, 244, RIGHT - LEFT, 62, 14, PANEL);
  const cols: [string, string][] = [["Issued", doc.issued], ["Due", doc.status === "paid" ? "Paid" : "On receipt"], ["Status", doc.status === "paid" ? `Paid${doc.paidOn ? ` ${doc.paidOn}` : ""}` : "Awaiting payment"]];
  cols.forEach(([name, value], i) => {
    const x = LEFT + 20 + i * 166;
    label(name, x, 268);
    say(value, x, 288, 11.5, { bold: true, max: 150 });
  });

  // What is being charged.
  label("Description", LEFT, 348);
  label("Amount", RIGHT, 348, "right");
  rule(358);
  let top = 384;
  for (const item of doc.items) {
    say(item.title, LEFT, top, 12.5, { bold: true, max: 360 });
    say(item.amount, RIGHT, top, 12.5, { bold: true, align: "right" });
    if (item.detail) say(item.detail, LEFT, top + 17, 10.5, { color: SOFT, max: 380 });
    top += item.detail ? 48 : 30;
    rule(top - 14);
  }

  // The one big number, on a black card.
  const cardTop = top + 14;
  box(LEFT, cardTop, RIGHT - LEFT, 112, 20, BLACK);
  say(doc.status === "paid" ? "PAID" : "TOTAL DUE", LEFT + 26, cardTop + 34, 9, { bold: true, color: doc.status === "paid" ? GREEN : AMBER });
  say(doc.total, LEFT + 26, cardTop + 80, 40, { bold: true, color: WHITE });
  say(doc.currencyLabel ?? "US dollars", RIGHT - 26, cardTop + 80, 11, { color: [0.63, 0.63, 0.65], align: "right" });

  // How to pay, with a link a person can tap.
  const payTop = cardTop + 150;
  let link: [number, number, number, number] | null = null;
  if (doc.status === "paid") {
    say("Thank you. This invoice is paid in full.", LEFT, payTop, 12, { bold: true });
    say("Keep this page as your receipt.", LEFT, payTop + 18, 10.5, { color: SOFT });
  } else {
    say("Pay online in one step", LEFT, payTop, 12, { bold: true });
    const url = fit(plain(doc.payUrl), 10.5, false, RIGHT - LEFT);
    const w = say(url, LEFT, payTop + 18, 10.5, { color: INK });
    fill(INK); ops.push(`${n(LEFT)} ${n(H - payTop - 20.5)} ${n(w)} 0.6 re f`);
    link = [LEFT, H - payTop - 23, LEFT + w, H - payTop - 8];
    say("Pay by bank transfer. Your payment is confirmed as soon as the money arrives.", LEFT, payTop + 40, 10, { color: SOFT });
  }

  rule(H - 76);
  say(`Quarter is a product of HashIT App Limited, Enugu State, Nigeria. Amounts are in ${doc.currencyLabel ?? "US dollars"}. Questions: hello@usequarter.com`, LEFT, H - 56, 8.5, { color: SOFT });

  const stream = ops.join("\n");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R${link ? " /Annots [7 0 R]" : ""} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    ...(link ? [`<< /Type /Annot /Subtype /Link /Rect [${link.map(n).join(" ")}] /Border [0 0 0] /A << /S /URI /URI (${plain(doc.payUrl).replace(/([\\()])/g, "\\$1")}) >> >>`] : []),
  ];
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info << /Title (Quarter invoice ${plain(doc.number).replace(/([\\()])/g, "\\$1")}) /Producer (Quarter) >> >>\nstartxref\n${xref}\n%%EOF\n`;
  // Every character is plain ASCII, so one character is one byte and the offsets above are exact.
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0x7f;
  return bytes;
}

/** The PDF as the text an email attachment or a download carries. */
export function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
