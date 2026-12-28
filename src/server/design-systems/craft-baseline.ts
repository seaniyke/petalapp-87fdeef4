/**
 * Universal craft baseline — appended to EVERY design-system playbook.
 *
 * Packages differ in mood (palette, type pairing, radius character, motion
 * tempo). They never differ on modern fundamentals: information hierarchy,
 * copy restraint, breathing room, fluid forms and plain-language voice. One
 * place, so a single package can never reintroduce 2010-era boxes or a
 * developer-console voice for a business that is not a developer tool.
 */
export const CRAFT_BASELINE = `### Universal craft baseline (applies to every package; the package above sets mood only)
- Hierarchy on every page: (1) one confident statement + one short line + one action; (2) scannable items — name, one line, the key number (price, time, size), an action; (3) fine print — policies, prep, terms, FAQs — lives in \`<Disclosure>\` from \`@/components/flow\` or a sheet, never as banners or paragraphs on the main canvas.
- Copy restraint: a section is a headline plus at most two short sentences. Cut anything a visitor would skim past.
- Voice matches the audience. Technical notation (\`01 //\`, item codes, coordinates, monospace spec labels, words like protocol/specification/dispatch) appears ONLY when the product itself is for developers or engineers. "Looks like Vercel/Linear/Apple" means their craft (type, spacing, light, motion), never their jargon.
- Breathing room: generous section spacing, wide gutters, imagery allowed to go full-bleed. Content is never cramped inside bordered boxes.
- Full-bleed canvas: section backgrounds, glows, photography and video run edge to edge; only content sits in \`<Container>\` (1280px default, wider sizes for showcases). Never box the whole page into a narrow column.
- Forms feel like Apple: \`<StepFlow>\` for anything over four fields, \`<ChoiceGrid>\` or \`<SegmentedControl>\` for choices instead of selects/radios, related fields grouped in one \`<FieldGroup>\`, the kit's large soft inputs (never shrink them to h-9/text-sm), a label above each field, gentle inline errors, one decision per step.
- Navigation lists every page the site has, including the booking/contact page, on desktop and in the phone menu; a header button never replaces a menu link.
- Image grids leave no dead space: in asymmetric or mixed-size galleries every tile fills its cell (\`h-full w-full object-cover\` with explicit aspect ratios or matched row spans), so smaller photos never sit above empty background.
- Tab titles are the brand alone or "Page — Brand"; never append filler like "Site" or "Website".
- Logos and marks inherit \`text-foreground\` so they read on every surface.
- Depth and motion follow the package's tempo, but every page has at least one moment of movement and one layered surface (\`<Surface>\`, \`glass\`, imagery behind content).
- The first screen is measured, at 1280×800 and at 390×844, and a build that fails it is sent back: the main headline is 4 to 9 words and wraps to at most 3 lines on a computer and 5 on a phone (use \`text-balance\` and a \`max-w-[..ch]\`; when it wraps further, shorten the words before shrinking the type); the main button is fully visible without scrolling at both sizes; and something to look at shares that screen with the words: a photograph, or the product's own screen built from components. Never words alone on a flat background.
- Headlines are sentence case in the package's display face at the package's weights. Never uppercase a headline longer than four words, never stretch or condense type, never set body copy in the display face.
- Every button and link has a visible hover, keyboard-focus and pressed state, and a main action is at least 44px tall. Cards that link somewhere respond to hover as one piece (lift, image scale or arrow nudge).
- Motion is part of the build, not an extra: sections enter with \`<Reveal>\` or \`<Stagger>\`, numbers count with \`<CountUp>\` (all from \`@/components/motion\`), with one distance and one duration across the site, and nothing moves for visitors who prefer reduced motion.
- The footer is finished: the brand mark, every page, a way to get in touch and one legal line, with enough space beneath the last line that nothing fixed to the screen edge can sit on top of it.`;
