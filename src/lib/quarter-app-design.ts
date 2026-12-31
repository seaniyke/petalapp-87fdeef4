/**
 * How one business's own app looks and moves. Pure rules, no I/O.
 *
 * Every app runs on the same proven money screens, so the look can never change what a payment does; what
 * differs is everything a customer sees and feels: the surface, the balance card, how actions are laid out,
 * the bottom bar, the corners, the type, how sign-in opens and how a payment is confirmed. A design is chosen
 * once, when a product is built, from the business itself (so two products never share one by default) and
 * from the founder's own words about how it should feel, and its owner can change any part later.
 */
export const SURFACES = ["auto", "light", "dark"] as const;
export const HEROES = ["glow", "mesh", "glass", "ink", "plain"] as const;
export const ACTIONS = ["bar", "orbs", "tiles"] as const;
export const DOCKS = ["glass", "capsule", "tabs"] as const;
export const SHAPES = ["soft", "round", "crisp"] as const;
export const TYPES = ["grotesk", "geometric", "editorial"] as const;
export const WELCOMES = ["aura", "wave", "split"] as const;
export const CONFIRMS = ["tap", "slide"] as const;

export type AppDesign = {
  surface: (typeof SURFACES)[number];
  /** The balance card. */
  hero: (typeof HEROES)[number];
  /** Whether the balance card is a row of cards to swipe: balance, then account details. */
  deck: boolean;
  actions: (typeof ACTIONS)[number];
  dock: (typeof DOCKS)[number];
  shape: (typeof SHAPES)[number];
  type: (typeof TYPES)[number];
  /** How the sign-in screen opens. */
  welcome: (typeof WELCOMES)[number];
  /** How a payment is confirmed before the PIN: a button, or a slide across. */
  confirm: (typeof CONFIRMS)[number];
  /** The colour the app wears when the business has not chosen its own. */
  color: string | null;
};

/** What each choice is called on the owner's screen. */
export const DESIGN_WORDS = {
  surface: { label: "Background", options: { auto: "Follows the phone", light: "Light", dark: "Dark" } },
  hero: { label: "Balance card", options: { glow: "Brand colour", mesh: "Moving colours", glass: "Frosted glass", ink: "Black card", plain: "Open figure" } },
  deck: { label: "Swipeable cards", options: { on: "On", off: "Off" } },
  actions: { label: "Actions", options: { bar: "Two buttons and a row", orbs: "Round icons", tiles: "Large tiles" } },
  dock: { label: "Bottom bar", options: { glass: "Floating glass", capsule: "Compact capsule", tabs: "Full-width tabs" } },
  shape: { label: "Corners", options: { soft: "Soft", round: "Rounder", crisp: "Sharp" } },
  type: { label: "Lettering", options: { grotesk: "Modern", geometric: "Geometric", editorial: "Elegant serif" } },
  welcome: { label: "Sign-in screen", options: { aura: "Moving glow", wave: "Colour waves", split: "Colour panel" } },
  confirm: { label: "Confirming a payment", options: { tap: "Tap a button", slide: "Slide to send" } },
} as const;

/** Colours an app can wear when its business has none: each deep enough for white text. */
export const PALETTE = ["#5B2EE5", "#0B6E4F", "#0A5BD3", "#C2410C", "#B4235A", "#0F766E", "#1F2937", "#7A3E0A", "#4338CA", "#9D174D", "#166534", "#1D4ED8"] as const;

const COLOUR_WORDS: Array<[RegExp, string]> = [
  [/\b(purple|violet|indigo)\b/i, "#5B2EE5"], [/\b(green|emerald)\b/i, "#0B6E4F"], [/\b(blue|navy|azure)\b/i, "#0A5BD3"], [/\b(orange|amber)\b/i, "#C2410C"],
  [/\b(pink|magenta|rose)\b/i, "#B4235A"], [/\b(teal|turquoise|aqua)\b/i, "#0F766E"], [/\b(red|crimson|maroon)\b/i, "#B91C1C"], [/\b(gold|golden|bronze|brown)\b/i, "#7A3E0A"],
  [/\b(black|charcoal|graphite)\b/i, "#1F2937"],
];

const HEX = /^#[0-9a-f]{6}$/i;
const one = <T extends string>(list: readonly T[], v: unknown): T | null => (typeof v === "string" && (list as readonly string[]).includes(v) ? (v as T) : null);

/** A stored design, read safely: anything not on the lists is refused whole, so a screen never gets half a look. */
export function cleanDesign(v: unknown): AppDesign | null {
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  const d = v as Record<string, unknown>;
  const surface = one(SURFACES, d["surface"]), hero = one(HEROES, d["hero"]), actions = one(ACTIONS, d["actions"]), dock = one(DOCKS, d["dock"]);
  const shape = one(SHAPES, d["shape"]), type = one(TYPES, d["type"]), welcome = one(WELCOMES, d["welcome"]), confirm = one(CONFIRMS, d["confirm"]);
  if (!surface || !hero || !actions || !dock || !shape || !type || !welcome || !confirm || typeof d["deck"] !== "boolean") return null;
  const color = typeof d["color"] === "string" && HEX.test(d["color"]) ? d["color"].toUpperCase() : null;
  return { surface, hero, deck: d["deck"], actions, dock, shape, type, welcome, confirm, color };
}

/** A small steady number from a business's id and the name of one choice, so each choice is made separately. */
function pick(seed: string, part: string): number {
  let h = 2166136261;
  const s = `${part}:${seed}`;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const from = <T>(list: readonly T[], seed: string, part: string): T => list[pick(seed, part) % list.length]!;

/**
 * The design a newly built product is given. The business's id decides each part by itself, so no two
 * products come out alike; the founder's own words about the feel, and what the product is, then take over
 * the parts they speak to. A sentence that is not about looks ("no dark patterns") changes nothing.
 */
export function designFor(seed: string, brief: string, productType: string | null = null): AppDesign {
  // What must not be shown is not a wish for it.
  const said = brief.slice(0, 6000).replace(/\b(no|not|never|without|avoid|isn'?t|don'?t)\b[^.;,\n]{0,40}/gi, " ");
  const has = (re: RegExp) => re.test(said);
  const d: AppDesign = {
    surface: from(["auto", "auto", "light", "dark"] as const, seed, "surface"),
    hero: from(HEROES, seed, "hero"), deck: pick(seed, "deck") % 2 === 0,
    actions: from(ACTIONS, seed, "actions"), dock: from(DOCKS, seed, "dock"), shape: from(SHAPES, seed, "shape"),
    type: from(["grotesk", "geometric", "grotesk", "geometric", "editorial"] as const, seed, "type"),
    welcome: from(WELCOMES, seed, "welcome"), confirm: from(CONFIRMS, seed, "confirm"),
    color: COLOUR_WORDS.find(([re]) => re.test(said))?.[1] ?? from(PALETTE, seed, "color"),
  };
  // What the product is gives it a starting character, which the founder's words can still overrule.
  if (productType === "crypto") { d.surface = "dark"; if (d.hero === "plain") d.hero = "glass"; }
  if (productType === "wallet") d.deck = true;
  if (has(/\b(dark|night|midnight|noir|black)\b/i)) d.surface = "dark";
  if (has(/\b(light|bright|white|airy)\b/i)) d.surface = "light";
  if (has(/\b(minimal\w*|simple|clean|calm|quiet)\b/i)) { d.hero = "plain"; d.shape = "crisp"; d.actions = "bar"; d.dock = "tabs"; }
  if (has(/\b(playful|fun|young|youth\w*|vibrant|colou?rful|lively|gen ?z)\b/i)) { d.hero = "mesh"; d.shape = "round"; d.actions = "orbs"; d.welcome = "wave"; }
  if (has(/\b(bold|loud|striking|energetic)\b/i)) { d.hero = d.hero === "plain" ? "glow" : d.hero; d.welcome = "split"; }
  if (has(/\b(premium|luxur\w*|elegant|classy|exclusive|private banking)\b/i)) { d.hero = "ink"; d.type = "editorial"; d.shape = "soft"; d.dock = "capsule"; }
  if (has(/\b(glass\w*|frosted|translucent)\b/i)) { d.hero = "glass"; d.dock = "glass"; }
  if (has(/\b(swipe\w*|slide to (send|pay|confirm))\b/i)) { d.deck = true; d.confirm = "slide"; }
  return d;
}

/** A different design for the same business: the next one along, for an owner who wants to see another. */
export function nextDesign(seed: string, brief: string, productType: string | null, turn: number): AppDesign {
  return designFor(`${seed}:${Math.max(0, Math.floor(turn))}`, brief, productType);
}

/** What the page's outer element carries, so the stylesheet can dress everything inside it. */
export function designAttrs(d: AppDesign | null | undefined): Record<string, string> {
  if (!d) return {};
  return { "data-surface": d.surface, "data-hero": d.hero, "data-actions": d.actions, "data-dock": d.dock, "data-shape": d.shape, "data-type": d.type, "data-welcome": d.welcome };
}

/** One plain sentence about a design, for the builder's notes and the owner's screen. */
export function designLine(d: AppDesign): string {
  const w = DESIGN_WORDS;
  return [
    `${w.surface.options[d.surface].toLowerCase()} background`, `${w.hero.options[d.hero].toLowerCase()} balance card${d.deck ? " that swipes" : ""}`,
    `${w.actions.options[d.actions].toLowerCase()}`, `${w.dock.options[d.dock].toLowerCase()} bar`, `${w.shape.options[d.shape].toLowerCase()} corners`,
    `${w.type.options[d.type].toLowerCase()} lettering`, d.confirm === "slide" ? "slide to send" : "tap to send",
  ].join(", ");
}
