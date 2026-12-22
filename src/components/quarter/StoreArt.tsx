import { useEffect, useRef, useState } from "react";
import { Download } from "lucide-react";
import { hint, quietBtn } from "./use-console";

type Brand = { name: string; color: string | null; logo: string | null };
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Dark or light writing, whichever reads on the brand colour. */
function inkOn(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.62 ? "#111111" : "#ffffff";
}

function mark(ctx: CanvasRenderingContext2D, brand: Brand, logo: HTMLImageElement | null, x: number, y: number, box: number, ink: string) {
  if (logo && logo.naturalWidth > 0) {
    const scale = Math.min(box / logo.naturalWidth, box / logo.naturalHeight);
    const w = logo.naturalWidth * scale, h = logo.naturalHeight * scale;
    ctx.drawImage(logo, x + (box - w) / 2, y + (box - h) / 2, w, h);
    return;
  }
  ctx.fillStyle = ink;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font = `700 ${Math.round(box * 0.78)}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  ctx.fillText((brand.name.trim()[0] ?? "A").toUpperCase(), x + box / 2, y + box / 2 + box * 0.04);
}

function paint(canvas: HTMLCanvasElement, kind: "icon" | "banner", brand: Brand, logo: HTMLImageElement | null) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const color = brand.color && HEX.test(brand.color) ? brand.color : "#111111";
  const ink = inkOn(color);
  const { width: w, height: h } = canvas;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, w, h);
  if (kind === "icon") { const box = w * 0.6; mark(ctx, brand, logo, (w - box) / 2, (h - box) / 2, box, ink); return; }
  const box = h * 0.44;
  mark(ctx, brand, logo, 96, (h - box) / 2, box, ink);
  ctx.fillStyle = ink;
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  const left = 96 + box + 56, room = w - left - 80;
  let size = 96;
  do { ctx.font = `700 ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`; size -= 4; } while (ctx.measureText(brand.name).width > room && size > 28);
  ctx.fillText(brand.name, left, h / 2, room);
}

const PIECES = [
  { id: "icon-1024", kind: "icon", w: 1024, h: 1024, type: "image/png", title: "App icon", note: "1024 × 1024. Apple and your phone package use this size.", look: "h-24 w-24 rounded-2xl" },
  { id: "icon-512", kind: "icon", w: 512, h: 512, type: "image/png", title: "Play Store icon", note: "512 × 512, for your Google Play listing.", look: "h-24 w-24 rounded-2xl" },
  { id: "feature-1024x500", kind: "banner", w: 1024, h: 500, type: "image/jpeg", title: "Play Store banner", note: "1024 × 500. Google calls it the feature graphic.", look: "aspect-[1024/500] w-full max-w-sm rounded-lg" },
] as const;

/** Store images made here, on this device, from the business's own logo and colour. Nothing is uploaded. */
export function StoreArt({ brand }: { brand: Brand }) {
  const refs = useRef<Record<string, HTMLCanvasElement | null>>({});
  const [note, setNote] = useState("");
  const [usesLogo, setUsesLogo] = useState(false);
  useEffect(() => {
    let live = true;
    const draw = (logo: HTMLImageElement | null) => {
      if (!live) return;
      for (const p of PIECES) { const c = refs.current[p.id]; if (c) paint(c, p.kind, brand, logo); }
      setUsesLogo(Boolean(logo));
    };
    draw(null);
    if (brand.logo) {
      const img = new Image();
      // The logo must be readable by the page for the pictures to be saved.
      img.crossOrigin = "anonymous";
      img.onload = () => draw(img);
      img.onerror = () => draw(null);
      img.src = brand.logo;
    }
    return () => { live = false; };
  }, [brand.name, brand.color, brand.logo]);

  function save(id: string, type: string) {
    const canvas = refs.current[id];
    if (!canvas) return;
    try {
      canvas.toBlob((blob) => {
        if (!blob) { setNote("That picture could not be saved. Try again."); return; }
        const url = URL.createObjectURL(blob), a = document.createElement("a");
        a.href = url;
        a.download = `${brand.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "app"}-${id}.${type === "image/png" ? "png" : "jpg"}`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 2000);
        setNote("Saved to this device.");
      }, type, 0.92);
    } catch { setNote("That picture could not be saved from this browser. Try another browser."); }
  }

  return <div className="space-y-4" data-testid="store-art">
    <p className={hint}>{usesLogo ? "Made from your logo and colour." : "Made from your colour and first letter. Add your logo in Settings and these redraw with it."}</p>
    <ul className="space-y-4">
      {PIECES.map((p) => <li key={p.id} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-4 rounded-lg border border-border p-4">
        <canvas ref={(el) => { refs.current[p.id] = el; }} width={p.w} height={p.h} className={`${p.kind === "icon" ? p.look : "h-24 w-24 rounded-lg object-cover"}`} style={p.kind === "banner" ? { width: "9.5rem", height: "auto" } : undefined} role="img" aria-label={`${p.title} for ${brand.name}`} />
        <div className="min-w-0">
          <p className="text-sm font-semibold">{p.title}</p>
          <p className={hint}>{p.note}</p>
          <button type="button" className={`${quietBtn} mt-3 h-9 gap-2 px-3`} onClick={() => save(p.id, p.type)}><Download size={14} aria-hidden="true" />Save picture</button>
        </div>
      </li>)}
    </ul>
    {note ? <p role="status" className={hint}>{note}</p> : null}
  </div>;
}
