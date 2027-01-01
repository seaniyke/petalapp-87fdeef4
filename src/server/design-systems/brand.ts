/**
 * A caller's own brand colour on a design-system package. Pure.
 *
 * A package's accents are written by hand, each with a text colour that reads on it. A business's own colour
 * is not one of them, so it is installed the same way an accent is: as `primary`, with `primary-foreground`
 * chosen by measurement (WCAG contrast), never by the package's other accent. Without this a builder writes
 * the colour by hand and pairs it with a text colour meant for a different button.
 */
import type { DesignSystemPackage } from "./loader";

const HEX = /^#[0-9a-f]{6}$/i;
export const isBrandHex = (v: unknown): v is string => typeof v === "string" && HEX.test(v);

type Rgb = { r: number; g: number; b: number };
const rgb = (hex: string): Rgb => ({ r: parseInt(hex.slice(1, 3), 16), g: parseInt(hex.slice(3, 5), 16), b: parseInt(hex.slice(5, 7), 16) });
const hexOf = ({ r, g, b }: Rgb) => `#${[r, g, b].map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("")}`;
const channel = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4); };
export const luminance = (hex: string): number => { const c = rgb(hex); return 0.2126 * channel(c.r) + 0.7152 * channel(c.g) + 0.0722 * channel(c.b); };
/** WCAG contrast ratio of two luminances or colours, 1 to 21. */
export const contrast = (a: string | number, b: string | number): number => {
  const la = typeof a === "number" ? a : luminance(a), lb = typeof b === "number" ? b : luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

/** Text on small buttons must reach this against its fill. */
export const TEXT_CONTRAST = 4.5;
/** A fill, a link or an outline must reach this against the page it sits on. */
export const SHAPE_CONTRAST = 3;
// Pure black, not a soft one: on a mid-tone fill only white or true black reaches 4.5 to 1.
const LIGHT_TEXT = "#ffffff", DARK_TEXT = "#000000";

/** The text colour that reads best on a fill. One of the two always reaches 4.5:1. */
export const readableOn = (fill: string): string => (contrast(fill, LIGHT_TEXT) >= contrast(fill, DARK_TEXT) ? LIGHT_TEXT : DARK_TEXT);

/** The lightness (0 to 1) of a package canvas written as `oklch(L ...)`; null when it is written another way. */
const canvasLight = (value: string | undefined): number | null => { const m = /oklch\(\s*([\d.]+)/.exec(value ?? ""); return m ? Number(m[1]) : null; };
/** Roughly the luminance of an oklch lightness: L cubed. Good enough to tell a dark canvas from a light one and to keep a fill off it. */
const canvasLuminance = (l: number) => Math.pow(Math.max(0, Math.min(1, l)), 3);

/** The brand colour moved towards white or black, in small steps, until it stands out from the canvas. */
function offCanvas(hex: string, canvas: number): string {
  if (contrast(hex, canvas) >= SHAPE_CONTRAST) return hex;
  const to = canvas < 0.18 ? 255 : 0;
  const c = rgb(hex);
  for (let t = 0.08; t <= 1; t += 0.08) {
    const next = hexOf({ r: c.r + (to - c.r) * t, g: c.g + (to - c.g) * t, b: c.b + (to - c.b) * t });
    if (contrast(next, canvas) >= SHAPE_CONTRAST) return next;
  }
  return to === 255 ? LIGHT_TEXT : DARK_TEXT;
}

export type BrandOverrides = { light: Record<string, string>; dark?: Record<string, string> };

/**
 * The accent to install for a brand colour: the package's own accent with `primary`, `primary-foreground`
 * and `ring` replaced, for each mode the package has. The fill is the brand colour itself wherever it stands
 * out from that mode's canvas, and the nearest shade that does where it would vanish into it.
 */
export function brandOverrides(pkg: DesignSystemPackage, accent: string, brand: string): BrandOverrides | null {
  const base = pkg.accents[accent];
  if (!base || !isBrandHex(brand)) return null;
  const mode = (own: Record<string, string>, canvas: string | undefined, fallback: number) => {
    const l = canvasLight(canvas);
    const fill = offCanvas(brand.toLowerCase(), l === null ? fallback : canvasLuminance(l));
    return { ...own, primary: fill, "primary-foreground": readableOn(fill), ring: fill };
  };
  const light = mode(base.light, pkg.tokens.root["background"], 1);
  const darkCanvas = pkg.tokens.dark["background"];
  return base.dark || darkCanvas ? { light, dark: mode(base.dark ?? base.light, darkCanvas ?? pkg.tokens.root["background"], 0) } : { light };
}
