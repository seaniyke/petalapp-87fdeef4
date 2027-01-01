# Build: full creative freedom on a sealed foundation

## The rule everything follows

| | Who makes it | Freedom |
|---|---|---|
| Public website | John and the builder | Total: pages, layout, motion, colour, type |
| Customer app (what a signed-in customer sees) | John and the builder | Total, designed around the product kind |
| Sign-in, identity checks, PIN, accounts, transfers, bills, cards, savings locks, crypto, rewards, the ledger | Quarter, already built | None. Reused as they are, never rewritten |
| The business owner's admin | Quarter's dashboard only | Never built by John or the builder |

Launch stays the ready-made app. Embed is untouched.

## What I confirmed in the code today

- The builder is told to write the public website only; its buttons link out to the shared customer app.
- After sign-in every Build business gets Quarter's shared screens (Thrift, Akawo, Savings, Remit, Crypto, Neobank), reordered by product kind and tinted by nine design switches. That is the sameness you see.
- The website's starting look is picked from a fixed table of eight looks and five layouts.
- Colour contrast is only judged by eye from screenshots. Nothing measures it, which is how a red button with black text can pass.
- Nothing tells the builder "never build an admin", and nothing checks for one.
- There is no edit path. A finished product can only be corrected by Quarter's own review findings, or rebuilt from nothing by you under Businesses.
- John has six actions. `studio_build` is worded "never to edit an existing app". He can switch only cards, crypto, dollars and the helper.
- John's written guidance is already over its 6,000 character allowance, so new guidance has to replace words, not add them.
- The customer app already runs on one list of named actions (about 90, each tied to a permission). This is the sealed foundation the new app will call.
- "Your phone app" sits inside the ready card on the home screen.

Not yet confirmed: exactly where the red and black button came from. Finding it on the real Queens Savers website is step one of Phase 1.

## How a generated app can be free and still safe

The builder writes the screens. Quarter keeps the keys. Three parts:

```text
theirname.com            generated website + generated customer app
        |  reads only (balance, activity, groups, goals, cards list)
        v
Quarter's customer service  ----  one catalogue of what each product kind may read and ask for
        ^
        |  every change: sign-in, PIN, identity, card details, any money movement
app.theirname.com        Quarter's sealed screens, wearing the business's design
```

1. **Reading is open.** After sign-in the generated app receives a short-lived, view-only pass for that one customer. It can draw balances, groups, goals and history any way it likes.
2. **Changing is sealed.** The generated app can only *propose* a change ("send ₦5,000 to Ada", "mark today's Akawo"). Quarter then shows its own approval step with the real name and amount from Quarter's records and takes the PIN there. Generated code never sees a password, a PIN, a card number or an identity document.
3. **Nothing leaks.** The built product is only allowed to talk to Quarter and the business's assistant. No outside scripts, no outside addresses.

This keeps your 30 Dec decision intact: generated code never runs on the address where the customer's session and money live.

## Phases

### Phase 1: The gate and the design standard (website first)
- Find the real cause of the red and black button on Queens Savers and fix that cause.
- Replace the fixed table of looks with a design made for each business: colours worked out from its brand colour, with the text colour on every button and surface chosen by measurement, so an unreadable pair cannot be produced.
- Add a measured contrast check to the finished-product review: every piece of text and every button, in its normal, pressed and disabled states, on a phone and a computer, on every page and not only the home page.
- Tell the builder the house rules in one block, and check each mechanically after the build:
  - no admin, dashboard or back office for the business owner
  - no sign-in form, PIN box, card field or payment form of its own
  - no provider named; the remittance, savings and thrift wording rules
  - lists of four lines that page; payments shown as "being processed", never failed
  - no demo notice, no light and dark switch unless asked, a real name and logo, nothing after the copyright line
- Every new check is told to the builder in the same terms it is measured in, so a correction can pass.

### Phase 2: Editing by chat (website)
- A "Change something" box on the ready card and in Set up. The owner types or says what they want.
- The change goes to the same project as a targeted edit: only what was asked changes.
- The live version stays online until the changed one passes the review. If it cannot pass after Quarter's own corrections, the old version stays and the owner is told plainly what to try instead. Nobody is left waiting.
- "Undo last change" returns to the previous version.
- Each change is recorded with its cost, visible to you under Businesses.
- Home card: "Your phone app" leaves the ready card and becomes a step after Go live.

### Phase 3: John gets the controls
- New action: ask for a change to the website or the app. Quarter shows it to the owner to confirm, as it does today for a build.
- New action: read where a build or change stands, so John never guesses.
- New action: undo the last change.
- Services John can suggest switching grow to thrift groups, Akawo, savings goals and rewards; he can also suggest the app's look.
- John is told the boundary in his own words: he shapes the website and the customer app, never an admin, and never sign-in, money, cards or identity.
- Guidance rewritten to fit the allowance, version raised so every linked business receives it.

### Phase 4: The sealed foundation for generated apps
- One catalogue: for each product kind, what the app may read, what it may ask for, which customer level each needs, and whether the business has it switched on. The builder's instructions, the app's helper file, the checks and John's guidance are all produced from it.
- The view-only pass and the customer service that answers it, limited to the product's own addresses.
- Sign-in handed over from Quarter's sealed screen to the generated app without the app touching it.
- The approval step for every change, wearing the business's design, returning the customer to the exact screen they left.
- Practice mode works the same way for a business still testing, with practice money and nothing real.
- The lock on what the built product may talk to.

### Phase 5: The builder writes the customer app
- The builder now produces website and customer app as one product, designed around the kind: an Akawo app is built around the daily card, a thrift app around the group and whose turn it is, and so on.
- It uses only what the catalogue offers. For a kind Quarter has no engine for yet (marketplace, cooperative, payroll) it builds nothing pretend and John says so.
- The review signs in as a practice customer and walks the app: opens each screen, proposes a payment, checks the approval step appears, checks contrast and the house rules on signed-in screens too.
- Editing by chat now covers the app as well as the website.
- The phone app wraps the new product.
- Pilot: rebuild Queens Savers (thrift), then Akawo.ng (Akawo). Their current websites stay online until the new ones pass.

### Phase 6: After the pilot
- What your reference videos showed and is still missing now becomes ordinary builder work: purpose chips, an own keypad, "balance after this", a limit bar on a card, promo banners, a year in review.
- Engines for the remaining kinds, one at a time.

## Decisions I made so you don't have to answer now (say if any is wrong)

1. The generated app lives with the website at the business's main address; `app.theirname.com` stays Quarter's sealed address for sign-in and approvals.
2. Every change, even a small one, goes through Quarter's approval step. Simple rule, nothing to get wrong.
3. Changes are free to the business, limited to ten a day each, with the cost recorded for you. Charging for changes can be added later without rework.
4. The launch price rule stays as it is. Because an app is more work than a website, I will show you what the two pilot builds cost before anything about price is touched.
5. The owner confirms every change John proposes. John never changes a live product on his own.

## What this does not include
- No partner admin of any kind.
- No new money feature. Every action already exists.
- No change to Launch or Embed.
- Micro-lending and agency banking stay out until you raise them.

## Technical details

- `rails/product.ts`: `productPrompt` gains a house-rules block and, from Phase 5, the catalogue for the business's kind; new `editPrompt`; `HOW_MEASURED` entries for contrast, admin, own forms. `productLook` and the `LOOKS` table are replaced by a per-business design package derived in code (still the single colour and font authority, as the project rule requires).
- `rails/product.server.ts`: new edit path beside `mendHeld` (from `ready`, claim the row, send a follow-up turn to the same project, keep `live_project_id` and `live_url` style fallback on the same project by build); counted in `quarter_owner_actions` per project; daily cap.
- New table for change requests (partner, words, state, build, previous build, cost), service role only, with grants and policies in the same migration.
- New pure catalogue in `src/lib` feeding the prompt, the helper file, the allow-list and `custard-guidance.ts`; `GUIDANCE_VERSION` raised.
- New public route under `src/routes/api/public/` for the view-only pass: bearer pass hashed at rest, origin limited to `productHosts` plus the business's own address, read actions only, mapped onto the existing `bankAction` catalogue by allow-list. Proposals are stored pending and executed only by the sealed approval screen through the existing action with the PIN.
- Sign-in handover as a one-time code exchanged for the pass; the session cookie stays on the sealed address.
- Response headers on the built product (the injected Pages worker) restrict scripts, connections and form targets.
- Mechanical file checks after each build: admin routes, password or PIN inputs, card fields, outside requests, stored passes, provider names.
- Contrast is computed in the review's own browser from rendered colours, not from a screenshot.
- Any change under `src/server/` used by generation: rebuild the agent bundle and raise `AGENT_CORE_VERSION`.
- Tests with each rule: the gate (admin, own forms), contrast pairs, edit states (live stays until pass, undo), pass is read-only, a proposal cannot execute without the sealed approval, cross-business and cross-customer reads refused. A safety review after Phases 2, 4 and 5.
- To verify before relying on it: that a newer build on the same project never replaces the address of the one currently live until Quarter accepts it; how practice data reaches a generated app; whether approval as a full page feels right on a phone or needs a sealed sheet instead.
