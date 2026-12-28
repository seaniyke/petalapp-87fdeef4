# Vivid — playbook

Colour-led and confident, the way the best consumer fintech and app brands look in 2026. The brand colour owns the first screen edge to edge; everything after it is crisp, white and calm. Inter Tight for headlines, Inter for everything else. Real people and the product's own screens carry the page, never clip-art.

## Non-negotiable

- **Semantic tokens only.** `bg-background`, `bg-card`, `bg-muted`, `text-foreground`, `text-muted-foreground`, `border-border`, `bg-primary text-primary-foreground`, `bg-foreground text-background`. Never a hex value or a raw palette utility.
- **The first screen is the brand colour.** A full-bleed `bg-primary text-primary-foreground` opening with the header sitting transparently on top of it. The headline is 4 to 8 words, the supporting line is one sentence, and the main button is `bg-background text-foreground` (light on colour) so it is the brightest thing on screen.
- **Something real to look at beside the words.** A photograph of a person using the product, or the product's own screen built from components (a balance card, a payment sheet, a phone frame), with two or three small floating surfaces overlapping its edge (`bg-card text-card-foreground rounded-2xl shadow-lg`): a payment received, a card, a rate. Never text alone on the colour.
- **Colour appears three times, not everywhere.** The opening, one bold mid-page band or card, and the closing call to action. Every other section is `bg-background` or `bg-muted`.

## Type scale

| Role | Classes |
|---|---|
| Hero headline | `font-serif font-semibold text-[2.75rem] leading-[1.05] md:text-6xl lg:text-7xl tracking-tight text-balance max-w-[14ch] md:max-w-[16ch]` |
| Section heading | `font-serif font-semibold text-3xl md:text-5xl tracking-tight text-balance` |
| Big number | `font-serif font-semibold text-5xl md:text-6xl tabular-nums tracking-tight` |
| Body | `text-base md:text-lg leading-relaxed text-muted-foreground` (on colour: `text-primary-foreground/80`) |
| Label | `text-sm font-medium` (sentence case, normal letter spacing) |

Headlines are sentence case. Never uppercase, never stretched, never heavier than semibold.

## Layout signatures

- Opening: words left, picture right on desktop; words first, picture below on a phone. The bottom edge of the opening curves or overlaps into the next section (`rounded-b-[2.5rem]` or a card pulled up with a negative margin).
- Stacked showcase cards: tall `rounded-3xl` panels that alternate `bg-foreground text-background`, `bg-muted` and `bg-primary text-primary-foreground`, each pairing one short claim with one product screen or photograph.
- A quiet trust row directly under the opening: three or four plain facts with numbers, no icons in circles.
- Steps as a horizontal sequence with a connecting line, not three equal cards.
- Closing: one full-bleed colour band with the same main button as the opening, then a complete footer on `bg-foreground text-background`.

## Surface and shape

Cards `rounded-3xl bg-card` with `shadow-sm`, no visible border on colour panels. Buttons `h-12 px-6 rounded-full font-medium`, with a trailing arrow that moves 2px on hover. Inputs `h-12 rounded-xl`.

## Motion — smooth and assured

240–500ms with the package ease. Sections rise in with `<Reveal>`, lists with `<Stagger>`, numbers with `<CountUp>` (all from `@/components/motion`). Floating surfaces in the opening drift gently (a slow 6–8s translate loop). Buttons lift 1px on hover and `active:scale-[0.98]`. Respect `prefers-reduced-motion`.

## Never

Gradient text, rainbow blobs, wide or condensed display faces, uppercase headlines, three equal icon cards, borders on everything, stock illustrations, a white first screen.
