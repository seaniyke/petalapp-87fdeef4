/**
 * Quarter's service agreement as a PDF: a cover, the agreement in numbered parts, and a signature page with the
 * signing record. Drawn by hand like the invoice, so it carries the same look and needs no library on the server.
 * Pure: the same agreement always gives the same bytes. A drawn signature is kept as lines, so it prints sharp.
 */
import { PAD, type AgreementBody, type AgreementSignature } from "@/lib/quarter-agreement";
import { plain, textWidth } from "./invoice-pdf";

export type AgreementDoc = {
  number: string | null;
  /** The day it was signed, as words, or null for a copy nobody has signed yet. */
  signedOn: string | null;
  body: AgreementBody;
  /** Quarter's side. Its signature is the mark its owner saved, or the name set in script while there is none. */
  quarter: { name: string; title: string; signature?: AgreementSignature | null };
  you: { name: string; title: string; signature: AgreementSignature | null };
  record: [string, string][];
};

const W = 595, H = 842, LEFT = 56, RIGHT = W - 56, FLOOR = H - 84;
type Rgb = readonly [number, number, number];
const INK: Rgb = [0.114, 0.114, 0.122], SOFT: Rgb = [0.431, 0.431, 0.451], LINE: Rgb = [0.88, 0.88, 0.9], PANEL: Rgb = [0.961, 0.961, 0.969], BLACK: Rgb = [0, 0, 0], WHITE: Rgb = [1, 1, 1], FAINT: Rgb = [0.63, 0.63, 0.65];
const n = (v: number) => (Math.round(v * 100) / 100).toString();
const esc = (t: string) => t.replace(/([\\()])/g, "\\$1");

/** Breaks a paragraph into lines that fit a width. A word longer than the line is left whole. */
export function wrap(raw: string, size: number, bold: boolean, max: number): string[] {
  const lines: string[] = [];
  let line = "";
  for (const word of plain(raw).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (line && textWidth(next, size, bold) > max) { lines.push(line); line = word; } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

export function agreementPdf(doc: AgreementDoc): Uint8Array {
  const pages: string[][] = [];
  let ops: string[] = [];
  const fill = (c: Rgb) => ops.push(`${n(c[0])} ${n(c[1])} ${n(c[2])} rg`);
  const say = (raw: string, x: number, top: number, size: number, o: { bold?: boolean; color?: Rgb; align?: "right"; font?: "F3" } = {}) => {
    const text = plain(raw), bold = o.bold === true;
    const at = o.align === "right" ? x - textWidth(text, size, bold) : x;
    fill(o.color ?? INK);
    ops.push(`BT /${o.font ?? (bold ? "F2" : "F1")} ${n(size)} Tf ${n(at)} ${n(H - top)} Td (${esc(text)}) Tj ET`);
  };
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
  const rule = (x: number, top: number, w: number, color: Rgb = LINE) => { fill(color); ops.push(`${n(x)} ${n(H - top)} ${n(w)} 0.8 re f`); };
  const label = (text: string, x: number, top: number, color: Rgb = SOFT) => say(text.toUpperCase(), x, top, 8, { bold: true, color });
  const mark = (x: number, top: number, side: number) => {
    box(x, top, side, side, side * 0.26, BLACK);
    const size = side * 0.36;
    say("Qtr", x + side / 2 - textWidth("Qtr", size, true) / 2, top + side * 0.63, size, { bold: true, color: WHITE });
  };
  const start = () => { ops = []; pages.push(ops); };
  const lines = (text: string[], x: number, top: number, size: number, lead: number, o: { bold?: boolean; color?: Rgb } = {}) => {
    text.forEach((t, i) => say(t, x, top + i * lead, size, o));
    return top + text.length * lead;
  };
  const b = doc.body;

  // The cover: what this is, who it is between, and its number.
  start();
  mark(LEFT, 56, 40);
  say("Quarter", LEFT + 52, 83, 20, { bold: true });
  say(doc.number ?? "Copy for reading", RIGHT, 80, 10.5, { color: SOFT, align: "right" });
  let top = 300;
  for (const word of b.title.split(" ")) { say(word, LEFT - 2, top, 58, { bold: true }); top += 62; }
  top = lines(wrap(`Between ${b.quarter.name} and ${b.you.name}`, 14, false, RIGHT - LEFT), LEFT, top - 22, 14, 20, { color: SOFT });
  const half = (RIGHT - LEFT - 24) / 2, partiesTop = 560;
  rule(LEFT, partiesTop, RIGHT - LEFT);
  ([[b.quarter, LEFT, "Quarter"], [b.you, LEFT + half + 24, "You"]] as const).forEach(([side, x, name]) => {
    label(name, x, partiesTop + 26);
    let at = lines(wrap(side.name, 12.5, true, half), x, partiesTop + 46, 12.5, 16, { bold: true });
    for (const line of side.lines) at = lines(wrap(line, 10, false, half), x, at + 1, 10, 14, { color: SOFT });
  });
  box(LEFT, 692, RIGHT - LEFT, 62, 16, BLACK);
  label(doc.signedOn ? "Signed" : "Status", LEFT + 22, 716, FAINT);
  say(doc.signedOn ?? "Waiting for signature", LEFT + 22, 737, 13, { bold: true, color: WHITE });
  label("Version", RIGHT - 22 - Math.max(textWidth("VERSION", 8, true), textWidth(b.version, 13, true)), 716, FAINT);
  say(b.version, RIGHT - 22, 737, 13, { bold: true, color: WHITE, align: "right" });

  // The agreement itself, in numbered parts. A heading is never left alone at the foot of a page.
  const head = () => { start(); mark(LEFT, 44, 22); say(`${b.title}`, LEFT + 32, 59.5, 10, { bold: true }); top = 104; };
  head();
  const INDENT = 34, textMax = RIGHT - LEFT - INDENT;
  for (const para of b.opening) {
    const ls = wrap(para, 11, false, RIGHT - LEFT);
    if (top + ls.length * 16.5 > FLOOR) head();
    top = lines(ls, LEFT, top, 11, 16.5) + 8;
  }
  top += 10;
  b.sections.forEach((section, s) => {
    const first = wrap(section.clauses[0] ?? "", 10.5, false, textMax);
    if (top + 34 + first.length * 15.5 > FLOOR) head();
    say(String(s + 1), LEFT, top, 13, { bold: true, color: SOFT });
    say(section.heading, LEFT + INDENT, top, 13, { bold: true });
    top += 24;
    section.clauses.forEach((clause, c) => {
      const ls = wrap(clause, 10.5, false, textMax);
      if (top + ls.length * 15.5 > FLOOR) head();
      say(`${s + 1}.${c + 1}`, LEFT, top, 9.5, { color: SOFT });
      top = lines(ls, LEFT + INDENT, top, 10.5, 15.5) + 7;
    });
    top += 16;
  });

  // The signatures, side by side, and the record of the signing.
  if (top + 470 > FLOOR) head(); else top += 14;
  say("Signatures", LEFT, top + 10, 24, { bold: true });
  say("Signed on screen. No witness is needed.", LEFT, top + 32, 10.5, { color: SOFT });
  const boxTop = top + 60, boxH = 208;
  const script = (text: string, x: number, at: number, max: number) => {
    const size = Math.min(28, max / (Math.max(plain(text).length, 1) * 0.42));
    say(text, x, at, size, { font: "F3" });
  };
  const sides = [
    { x: LEFT, who: "For Quarter", name: doc.quarter.name, title: doc.quarter.title, sig: (doc.quarter.signature ?? { kind: "typed" }) as AgreementSignature | null, done: true },
    { x: LEFT + half + 24, who: "For you", name: doc.you.name, title: doc.you.title, sig: doc.you.signature, done: doc.signedOn !== null },
  ];
  for (const side of sides) {
    box(side.x, boxTop, half, boxH, 16, PANEL);
    label(side.who, side.x + 18, boxTop + 28);
    const padW = half - 36, padH = 78, padTop = boxTop + 42;
    if (side.sig?.kind === "drawn") {
      const scale = Math.min(padW / PAD.width, padH / PAD.height);
      ops.push("q 1.3 w 1 J 1 j 0.114 0.114 0.122 RG");
      for (const stroke of side.sig.strokes) {
        const path: string[] = [];
        for (let i = 0; i + 1 < stroke.length; i += 2) path.push(`${n(side.x + 18 + (stroke[i] ?? 0) * scale)} ${n(H - padTop - (stroke[i + 1] ?? 0) * scale)} ${i === 0 ? "m" : "l"}`);
        // A single tap is a dot: a line back to itself, drawn round by the line cap.
        if (path.length === 1) path.push(path[0]!.replace(/m$/, "l"));
        ops.push(`${path.join(" ")} S`);
      }
      ops.push("Q");
    } else if (side.sig) script(side.name, side.x + 18, padTop + 56, padW);
    else say("Waiting for signature", side.x + 18, padTop + 52, 11, { color: FAINT });
    rule(side.x + 18, padTop + padH + 8, padW, [0.78, 0.78, 0.8]);
    let at = lines(wrap(side.name, 11.5, true, padW).slice(0, 2), side.x + 18, padTop + padH + 28, 11.5, 15, { bold: true });
    at = lines(wrap(side.title, 9.5, false, padW).slice(0, 2), side.x + 18, at, 9.5, 13, { color: SOFT });
    if (side.done && doc.signedOn) say(doc.signedOn, side.x + 18, at + 3, 9.5, { color: SOFT });
  }
  if (doc.record.length) {
    let at = boxTop + boxH + 44;
    label("Signing record", LEFT, at);
    rule(LEFT, at + 12, RIGHT - LEFT);
    at += 32;
    for (const [name, value] of doc.record) {
      say(name, LEFT, at, 9.5, { color: SOFT });
      const ls = wrap(value, 9.5, false, RIGHT - LEFT - 150);
      lines(ls, LEFT + 150, at, 9.5, 13);
      at += Math.max(ls.length, 1) * 13 + 9;
    }
  }

  // The same foot on every page after the cover.
  pages.forEach((page, i) => {
    ops = page;
    rule(LEFT, H - 60, RIGHT - LEFT);
    say(`${QUARTER_FOOT}${doc.number ? `  ${doc.number}` : ""}`, LEFT, H - 42, 8.5, { color: SOFT });
    say(`Page ${i + 1} of ${pages.length}`, RIGHT, H - 42, 8.5, { color: SOFT, align: "right" });
  });

  const kids = pages.map((_, i) => `${6 + i * 2} 0 R`).join(" ");
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    `<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Times-Italic /Encoding /WinAnsiEncoding >>",
  ];
  pages.forEach((page, i) => {
    const stream = page.join("\n");
    objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R /F2 4 0 R /F3 5 0 R >> >> /Contents ${7 + i * 2} 0 R >>`);
    objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => { offsets.push(out.length); out += `${i + 1} 0 obj\n${body}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info << /Title (Quarter service agreement${doc.number ? ` ${esc(plain(doc.number))}` : ""}) /Producer (Quarter) >> >>\nstartxref\n${xref}\n%%EOF\n`;
  // Every character is plain ASCII, so one character is one byte and the offsets above are exact.
  const bytes = new Uint8Array(out.length);
  for (let i = 0; i < out.length; i++) bytes[i] = out.charCodeAt(i) & 0x7f;
  return bytes;
}
const QUARTER_FOOT = "HashIT App Limited, trading as Quarter. 56 Chime Avenue, New Haven, Enugu State, Nigeria.";
