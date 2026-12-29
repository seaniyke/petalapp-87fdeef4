# Build path: one conversation from idea to product

## What the partner experiences

1. **Sign up, choose Build.** Their business intelligence is created straight away. No idea has to be typed first.
2. **Home opens on "Describe your product."** One chat box, the same design as the landing page: **+** to attach, a mic that writes spoken words into the box, and a round **↑** to send.
3. **They shape the product with their business intelligence**, by typing or by voice. It asks about customers, services, how money comes in and goes out, pricing and launch scope, and keeps the brief as they talk.
4. **They read the whole brief and tap Approve.** A spoken yes does not approve it.
5. **Quarter receives the approved brief** and Home shows it as **Your product brief** with **Change** and one white **Build my website**. Approval alone never starts a build.
6. **Build, review, go live** continue as today: progress note while building, preview on top when ready, quiet **Services** and **Go live** rows.

A partner arriving from the landing page with an idea already typed starts at step 3 with that idea as the opening message.

```text
Sign up (Build) -> intelligence opens in venture mode -> conversation
   -> Approve brief -> Quarter stores it -> "Build my website" -> build -> preview -> Go live
```

Launch and Embed are untouched: same sign-up, same assistant, same white Go live button.

## Rules that hold throughout

- The approved brief says what the founder wants. It is not a promise that Quarter offers every item; anything Quarter does not offer stays listed as an open question and is not built.
- Services are switched on only by the partner in Services, never guessed from the brief.
- A changed brief needs a new approval; until then the last approved version is the one Quarter builds from.
- If the business intelligence cannot be reached, the two-step fallback stays (type the idea, **Save idea**, then **Build my website**) so nobody is stuck.
- One white button on the screen at a time. One name for the state: **Test mode · 0/10 accounts**.

## Screen changes

- **Describe your product** box replaced with the landing-page chat box (+, mic, ↑). The mic dictates into the box instead of opening the helper.
- The top-bar mic is hidden on this step so there are not two mics.
- New state **Shaping your product** while the conversation is open and no brief is approved, with a quiet "Brief not approved yet" line.
- New state **Your product brief**: name, summary, who it is for, features, money in and out, launch scope, open questions, with **Change** (reopens the conversation) and **Build my website**.
- Existing Build businesses with a saved idea keep it and see step 5 directly. Josh pay, which has no real idea, starts at step 2.

## Build order

1. Open the intelligence on Build sign-up in venture mode; Launch and Embed send no mode.
2. Receive and store the approved brief (signed notice, plus a read before building).
3. Build from the stored approved brief.
4. Studio states and the landing-page chat box.
5. Refresh the guidance sent to every business's intelligence so it knows the Build conversation and its limits.
6. End-to-end checks.

## End-to-end checks

- Tests: venture mode sent only for Build; notice with a bad signature refused; repeat `brief_id` ignored; older version never replaces a newer one; a brief for another business's workspace refused; build uses the approved brief; fallback idea still works; Launch and Embed link-up unchanged.
- Signed test notice posted to Quarter's address, then the stored brief read back.
- Browser, at 344px, 430px and 1280px: new Build sign-up to the chat box, dictation fills the box, send opens the conversation, approved brief appears with one white button, Change reopens, dock never covers a control, Launch and Embed screens unchanged.
- One real run with Custard AI once their version is published: sign-up, conversation, Approve, brief arrives. Until that run happens the link is reported as untested, since Custard AI has not tried it either.
- **Build my website** tapped once on a test business to check the building and ready screens, then the test business removed.

## Technical details

- `custard.ts` `openingRequest`: add `mode: "venture"` when the path is `build`; drop the brief requirement for Build. `openBusiness` and the dashboard open the workspace for every path on first visit. Read `partner.mode` from the answer.
- Path switch while testing: re-send the opening request with `mode: "venture"` or `"default"` so the mode follows the path.
- New table `rails_product_briefs` (`partner_id`, `brief_id` unique, `version`, `approved_at`, `schema`, `brief` jsonb), service-role only, RLS on with no public policies. Upsert keeps the highest version per partner.
- `custard.ts` notice parsing and `custard.server.ts`: handle `custard.venture.brief_approved` after the existing signature check, match `workspace_id` to the partner, validate `custard.product_brief.v1` with every field present, answer 2xx within 8 seconds, dedupe on `brief_id`.
- `custard-api.server.ts`: `readBrief(partnerId)` calling `GET /partners/:id/brief`; used when the dashboard loads a Build business with no stored brief and again just before a build, so a missed notice cannot block or mislead.
- `product.server.ts`: build input becomes the approved brief rendered to text (product name, summary, audience, features, money in/out, launch scope, brand direction), falling back to `ownWords(brief)`. `open_questions` and `later` are excluded from the build.
- `console.ts`: expose `product_brief` (approved fields, version, `revising`) and `brief_status` to the dashboard.
- `Studio.tsx`: stages `describe`, `shaping`, `brief`, `building`, `ready`; shared composer component extracted from `Home.tsx` (`q-co-box`) so both screens use one.
- `custard-guidance.ts`: add the Build conversation and its limits; raise `GUIDANCE_VERSION`; rebuild the agent bundle and bump `AGENT_CORE_VERSION`.
- `AGENTS.md`: one rule recording that Build briefs come only from the approved Custard AI brief, with the typed idea as fallback.

## Depends on

- Custard AI publishing its venture-mode version. Quarter's side can be built and tested with signed sample notices before that; the real run waits on them.
