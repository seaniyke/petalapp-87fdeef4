# Starter level and the verified wallet (owner, 1 Jan 2027, evening)
- [x] Step 1: every BVN, NIN and ID number kept sealed for Quarter's owner alone; Limits screen beside Prices.
- [x] Step 2 (21:15 UTC): a starter adds money and pays bills only; a passed ID check without a bank account is a verified wallet (bills, sending to other customers, own-name bank withdrawal, dollar card) under the owner's Limits figures; what a wallet may hold is decided in the database; businesses are told both ways up. Rule tests pass; partner reference and Postman file updated (the two withdrawal requests added).
  - Not checked: a real customer passing the ID check and then sending or withdrawing with real money (needs publishing and a live customer).
  - Today the ID-check way opens only when a business starts it for its customer; nothing offers it by itself yet (step 5).
- [ ] Step 3: buying, selling, sending and receiving crypto from the verified wallet.
- [ ] Step 4: the naira card loaded from the wallet, address typed when the card is requested.
- [ ] Step 5: the upgrade screens that move from BVN to NIN to the ID check by themselves, in the standard and custom apps, and the support wording.

# Starter wallet: own-name way out and one balance (owner, 1 Jan 2027, 19:46 UTC)
- [x] A level 0 wallet pays out only to a bank account in its owner's own name (the bank's name is read on every request); a day's total never passes what the wallet may hold; names lock once the wallet is funded
- [x] Opening a bank account moves the whole wallet into it; money reaching the old wallet later follows; unclear answers are looked up, never sent again
- [x] Checked: 20 new rule tests, the database's own rules on a throwaway customer (undone), partner guide updated
- [ ] Not checked: a real payout or a real upgrade with money in the wallet (needs a live customer and publishing)
- [ ] Not built: starting Launch and Build customers at level 0 (sign-up still asks for BVN or NIN first), and the wallet steps inside the standard and custom apps
- [x] Postman file for partners now has the two withdrawal requests

# Custom apps: the customer never leaves the app (owner, 1 Jan 2027, 18:22 UTC)
- [x] Batch 1, foundation: sign-in with an emailed code, opening an account (BVN or NIN and the bank's code), first PIN, changing the PIN, approving with the PIN (bank transfer, bills, thrift, savings, Akawo, rewards), the customer's level and identity check, sign-out. All inside the custom app, as Quarter's own finished parts that wear each app's design; nothing sends a customer to usequarter.com. The builder is also told how a money app is laid out on a phone and a computer.
  - Checked here: 3,923 tests pass, the parts compile as shipped, and a sample app was driven in a real browser on a computer and a phone (sign in, wrong and right code, open an account, first PIN, approve with wrong then right PIN, cancel, change PIN, sign out) with the address never changing.
  - Not checked: a real build made with these parts, a real customer's emailed code or bank code, the identity check's page opening inside a custom app (its provider must allow being shown there), and a practice sign-in on Queens Savers. Needs publishing, the build server on version 2027-01-01-in-app-parts-v15, then "Build again" for Queens Savers.
  - Until their batches are built, cards, crypto trades, dollars and money from abroad are shown without buttons inside a custom app.
- [x] Batch 2, everyday money: sending to another customer of the same business by username, phone or account number; the real name on a bank account, meter or decoder shown before paying; a statement between two days; receipts from a tapped line; removing a saved recipient. Saved, 3,900+ tests pass, practice mode covered. Not tried on a real build or with real money.
  - Left out on purpose: funding a wallet before a bank account, opening the bank account later and wallet to bank. Customers of a Launch or Build business always open with a bank account, so those steps only exist for Embed businesses' own apps.
  - Build server must report version 2027-01-01-send-to-people-v16 before a rebuild counts.
- [ ] Batch 3: the crypto wallet (activate, home, receive, send, buy, sell, swap, auto-convert, payment request, rates).
- [ ] Batch 4: cards (issue, fund, withdraw, details in the card maker's frame, controls, freeze, card PIN, authorizations, dispute, close) and dollar accounts.
- [ ] Batch 5: remittance (receive link, send abroad), rewards promo and invite parts, payment links, support.

# PayNaija Google Play delivery (1 Jan, 17:06 UTC)
- [x] Embed setup, website origins, logo and current assistant guidance; $12.51 Custard credit carried across once (balance immediately afterward $14.51).
- [x] Signed Google Play AAB made for com.paynaija.app, version code 1; archive integrity, configuration and signature verified; delivered in Files. Upload key backed up privately.
- [ ] Store upload, listing, review and any Google-required testing wait on access to PayNaija's own Play Console. No store publication claimed.
- [ ] PayNaija must finish owner verification, payout account and brand colour in its portal; live-money journeys and installation on a real phone remain untested.
- [ ] Add Google's final app-signing fingerprint to PayNaija's website after Play App Signing is configured; the upload certificate is not the installed Play app's certificate.

# Queens Savers pilot failures (1 Jan, 15:08 UTC)
- [x] 405 on the signed-in app: the built-site guard took a loading screen for a blank page and reported it to an address that refuses reports. Guard no longer alarms while loading, reports to a working address, and the check ignores that request.
- [x] 404 when put online: a fresh upload is given time to appear before it is called broken.
- [ ] Publish, wait for build server v13, put Queens Savers through again, then start Akawo.ng.

# Build: full creative freedom on a sealed foundation (plan approved 1 Jan 2027)
- [x] Phase 1, the gate and the design standard: cause of the unreadable button found on the real Queens Savers website (its orange written by hand beside a text colour meant for a white button, 3.8 to 1); a business's colour is now installed as the primary colour with a measured text colour; the build server measures text contrast on every page it checks, phone and computer; the builder is told and checked: no admin, no password, PIN, code, card or identity field, no provider name, no demo notice. Akawo.ng's red brand colour was being ignored by its website; the brand colour now comes first, as in the app. Rule tests pass.
- [ ] Phase 1 is live only after publishing AND after the build server takes the new engine (version 2027-01-01-brand-contrast-v10); until then new builds use the old rules. Not measured: a button while pointed at or pressed; lists of four lines, the light and dark switch and the logo are told to the builder but not checked mechanically. The existing Queens Savers and Akawo.ng websites are unchanged until they are built again (Phase 5 pilot).
- [x] Home card: "Your phone app" no longer sits in the ready card; it appears after the owner has applied to go live. Not seen signed in.
- [x] Phase 2, editing by chat (website): "Change something" under the finished product; the change is written and checked beside the live version, which stays online until it passes; a change that cannot pass puts the files back and gives a plain reason; "Undo" returns to the version before; ten a day, free, cost recorded; an email says how each change ended. The build server now always records a build's own fixed address. 10 rule tests pass.
  - Correction: earlier versions of a Quarter-built website's files were NOT kept anywhere (project_versions is empty for them). Each change now saves its own copy of the files.
  - Akawo.ng's record now points at its last build's fixed address (same page as before). Toluwase LFRZ Ventures has only the lasting address on record: changes stay closed for it until it is built again (Quarter's owner is emailed if its owner asks).
- [ ] Phase 2 not exercised: a real change from start to finish (needs publishing AND the build server update), the box on screen signed in, and the email in an inbox. The plan also named Set up as a second place for the box; it is only on Home, since nothing may appear twice.
- [x] Phase 3, John's controls (1 Jan, 12:55 UTC): John can pass on a change to the finished website in the owner's words, offer to undo the last one, and read where a build or change stands; each change and undo is a card on Home the owner confirms. He can also suggest Savings goals, Akawo, Cashback and Referrals beside cards, crypto, dollars and the helper, and open the app's look. His notes say the boundary (website and customer app only; never an admin, sign-in, PIN, identity, money, cards or savings screens). Custard AI's voice limit is now 8,000 (read in its code); John's notes are 7,907 by its own count, version 19.
  - Found: Custard AI keeps only 300 characters of each action's words, so most of what John was told about the screens (1,334 characters) never reached him. Every action now fits, and the screen meanings travel in his notes.
  - Not included: a thrift switch (thrift is set when the product is built; there is no owner switch to suggest). Changing the customer app by chat comes with Phase 5; today a change covers the website.
- [ ] Phase 3 not exercised: a real conversation with John using the new requests (needs publishing, then each linked business opening its dashboard so version 19 is sent). The receptionist's notes are now measured against its real 8,000 room and fit.
- [x] Phase 4, the sealed foundation (1 Jan, 13:30 UTC): one catalogue of what a built app may read and ask for; sign-in stays on Quarter's sealed screen and is handed to the app as a one-time code; the app's pass only reads and lasts 15 minutes; every change is only proposed, then approved with the PIN on Quarter's own screen (real name and amount looked up by Quarter) and carried out once; practice customers with practice money for a business still testing. Tried end to end in practice mode on Queens Savers (handover, reads, a transfer approved, wrong PIN, cancel, opening the approval twice).
  - Asks built: bank transfer, bills, thrift (start a group, join, start, leave, pay a round), savings goals and Akawo cards (start, set aside, open, open early, follow my plan), move rewards. Cards, crypto, dollars and money from abroad can be read; changing them still happens in Quarter's own app.
  - Not in Phase 4: nothing is wired into the builder yet (its instructions and the helper file exist and are tested, Phase 5 uses them); the built website is not yet limited to talking only to Quarter (needs the build server); John's notes do not mention this yet (no room was spent before it is used).
- [ ] Phase 4 not exercised: a real signed-in customer of a live business through the door (no live business has a built product), and the door on a business's own domain name.
- [x] Phase 5, the builder writes the customer app (1 Jan, 14:00 UTC): every new build and every "Build again" is now the website and the customers' own app under /app, designed around its kind (thrift around the group, Akawo around the daily card, savings around goals, a digital bank around the account; crypto and remittance show what can be read and hand the rest to the secure area; a kind with no engine builds nothing pretend). The builder is told every read with the exact shape of its answer and every change with what it takes; the helper file is Quarter's, written again on every turn and again at delivery with the real addresses.
  - Checked in what is written: names the product does not have, any call to the network or a database of its own, customer details kept in the browser, a missing app, sign-in or return step. Each is sent back with how it is read and the rules again.
  - Found: the two products built before were each given a database and sign-up of their own by the builder, because nothing told it their data was Quarter's. A Quarter product is now never given one.
  - Signed-in review: the build server opens the app's screens as a practice customer on a computer and a phone and measures them like every other page; the practice sign-in can only read, and works at a testing or live business. If it stops being accepted, what was seen is dropped and the product is held for Quarter's owner, never sent back to the builder. Tried against the running app here: reads answered, a change refused, every other address refused, and the helper read from a real browser.
  - A built page may call only its own address, Quarter and the assistant. A change by chat now covers the website and the app for a product that has one; a product built before keeps its website-only rules until it is built again. John's notes say so (version 20, 7,940 of 8,000).
- [ ] Phase 5 pilot, waits on two things in this order: the build server taking version 2027-01-01-customer-app-v11 (it updates itself when this work is saved), then publishing. After that, "Build again" for Queens Savers, then Akawo.ng, under Businesses; their current websites stay online until the new ones pass.
- [ ] Phase 5 not exercised: a real build under the new instructions (nothing can be built from this computer), so no built app has been seen yet; the page rule in a real browser on a built product's address; the signed-in review on the build server itself. Not included: the phone app still opens Quarter's standard app, not the built one; the signed-in review opens screens but does not press buttons in them; screens whose address needs a name (one group, one goal) are not opened by the review.
- [x] Phase 6 (1 Jan, 14:10 UTC): a built app may use an own keypad, "balance after this" and purpose chips on Send, a limit bar on a card, a banner of what the business is giving now with a promo code box, and a year in review. Each is offered to the builder only where the product has what it shows, and each reads only from Quarter. Rule tests pass; practice mode answers the new reads.
  - Also done: a business's phone app opens its own built app when the business has its own live domain name (otherwise Quarter's standard app, because a built product's own address changes with every change); Quarter's own check now signs in as a customer with a running group, a goal and a marked card, not empty screens; the receptionist's notes are measured against its real 8,000 room.
  - Left out on purpose: the check pressing buttons inside an app (every app's screens are invented, so a press cannot be checked reliably; what the app may ask for is checked in its code instead). Not built: card colour chosen by the customer, passkey unlock, receipt scanning.
- [ ] Phase 6 not exercised: a real build using these touches; a real year in review for a real customer; a phone app package opening a built app.
- [x] Published 1 Jan, 14:10 UTC; the live site answers the app door and the build server runs version 2027-01-01-app-touches-v12.
- [ ] Pilot: Queens Savers started building again at 14:12 UTC (its current website stays online). Akawo.ng starts once Queens Savers has finished.

# Assistant pricing and KeshPay compensation (1 Jan 2027)
- [x] Shared live assistant markup reduced from 50% to 10%; fallback aligned and 43 pricing/credit tests passed.
- [x] Added KeshPay's $20 compensation once; verified one credit entry and a $37.07 balance immediately afterward.

# KeshPay hosted identity check (1 Jan 2027)
- [x] Level 2 no longer uses the combined ID-plus-address form; Level 3 has its own proof-of-address-only workflow.
- [x] KeshPay has separate white-labelled workflows, its orange logo and colours, and the check opens inside Quarter's branded page. The start screen no longer offers a premature return; Cancel appears only once the check is open.
- [x] Checked a fresh provider session and the real Quarter page on phone and desktop: KeshPay branding, ID and Selfie only, no Didit wordmark, no proof-of-address step; Start opens in-page and Cancel returns. Temporary test records were removed.
- [ ] No real customer document was submitted and no completed decision was exercised; that remains a live KeshPay test.

# Akawo.ng's Custard AI link and two rebuilds (31 Dec, 10:20 UTC)
- [x] Why the link never happened: Custard AI refuses to attach an existing account on Quarter's word, and Quarter only emailed its own owner. Quarter now asks the owner, in their own Custard AI, to link their business, and saves the link by itself once they agree (on Custard AI's notice or the next dashboard visit). Rule tests pass.
- [x] Request sent to miracleyoungonuoha@gmail.com on 31 Dec, 10:14 UTC (open until 14 Jan).
- [ ] Waits on her: opening Custard AI and agreeing to link "Mira Beauty". Until then Custard AI answers "no active link" and nothing can be saved on Quarter.
- [ ] Waits on Custard AI (other project): renaming that workspace to Akawo and replacing its business information. Quarter has no way to rename a workspace there; once linked, Quarter sends its own guidance by itself.
- [x] "Build again" for Quarter's owner (Businesses, Built products): a new build from nothing as the kind of product the business now is; the website online stays up until the new one is ready; price and trial kept; recorded as an owner action.
- [x] Queens Savers (thrift) and Akawo.ng (Akawo) started building again at 10:18 UTC; each app now has a design of its own.
- [ ] Review found the rebuild took both old websites offline ("Temporarily unavailable") and could have changed an older price. Fixed in code and checked on this computer; the live site only honours it after publishing, so both stay unavailable until their new builds finish or the app is published.
- [ ] Not seen yet: either finished website, and "Build again" on screen signed in. Akawo.ng's website is written from her saved first words (a general financial app) plus the Akawo service; she has not described Akawo in her own words.

# Akawo and the remaining items (31 Dec, 09:50 UTC)
- [x] Akawo daily savings card: marked each day in the app with the PIN (owner confirmed 09:29 UTC), one day's amount kept by the business when the card closes, early or on its day; customer screen, practice, owner view (Customers, Cards), builder, both assistants (version 17); Akawo.ng's test business switched to it.
- [x] A crypto exchange's customers make payment links ("Get paid in crypto") that settle in naira.
- [x] Savings: switches for Savings goals and Akawo under Set up, Services; "follow my plan for me"; a card paused for savings says so. Fixed: the dashboard never read the savings switch, so the owner's Savings tab and the early-opening price row could not show.
- [x] Checked: full test suite (3,764), database self-checks of the Akawo and follow-my-plan rules on made-up records (undone), practice runs on a phone-sized screen (Akawo card from start to payout, payment link made and paid, the switch).
- [ ] Not exercised: real money on any of these (needs publishing and a live business). The Services switches, the owner's Cards tab and the kept day under Money were not seen signed in.
- [ ] Akawo.ng's Custard AI workspace is not linked: Custard AI says her email already has an account, so Quarter needs that workspace's ID from Custard AI.
- [ ] Not built: cash taken by a field collector (belongs with agency banking); the owner's list of a crypto exchange's payment links; from the owner's videos: card colour chosen by the customer, purpose chips and own keypad on Send, promo banners, year-in-review story, receipt scanning.
- [ ] Next: discuss agency banking (owner, 09:24 UTC), not started on purpose.

# Target savings (31 Dec, 07:40 UTC)
- [x] Goals (name, target, the day it opens, optional plan), setting money aside with the PIN, the check on every payment out of the account, account-linked cards paused and switched back on, goals opening by themselves on their day, the owner's read-only Savings tab under Customers, practice mode.
- [x] Owner (31 Dec, 07:23 UTC): a customer can open a goal early for a fee the business sets under Set up, Prices and keeps. With no price set, goals stay locked until their day.
- [x] Checked: rule tests, a database self-check of every rule on made-up records (undone), and a practice run on a phone-sized screen (make a goal, wrong PIN refused, set aside, balance drops, skip to its day, open, open another early for a 5% fee).
- [x] The business assistant (version 16) and the receptionist's notes say target savings is built and that Brand also changes the app's look. To fit the length allowance, three small lines were cut: "Other prices: the dashboard", "In test: links and rules only", and "a card app" from the receptionist's list.
- [ ] Not exercised: real money set aside, a real payment refused for dipping into savings, a real card paused and switched back on, a real early-opening fee (needs publishing and a live business with savings on). The Savings tab and the new price row were not seen signed in.

# Custom builds that never look alike (31 Dec, 01:50 UTC)
- [x] Builder instruction rewritten: no "website only" brochure, no fixed pages, layout or photographs-only rule; the design, motion and interaction are invented per business. Still fixed: the website takes no sign-in details, PIN or payment.
- [x] Each built product's app gets its own design at build (background, balance card, swipeable cards, round-icon or tile actions, three bottom bars, corners, lettering, sign-in opening, slide to send, colour), from the business and the founder's words; the website starts from a matching look and is told how the app is designed.
- [x] Owner can change the app's look in Set up, Brand: a new look in one tap or each part by hand, with a live preview. Standard apps keep today's look until their owner chooses one.
- [x] Landing page typed lines now name the products Quarter builds.
- [x] Checked: 52 rule tests; three different designs walked on a phone-sized screen in practice mode (sign-in, home, swipe to account card, send from a saved recipient; a tap on "slide to send" did nothing and a slide sent).
- [ ] Not seen: the look picker signed in on the dashboard; the black-card balance style on screen; a real build written under the new instruction (needs publishing, then a new build); any look on a real phone.
- [ ] From the owner's reference videos, not built: card colour chosen by the customer, purpose chips and own keypad on Send, balance-after while typing, card spending limit bar, promo banners, year-in-review story, passkey unlock, receipt scanning.

# Urgent product types (31 Dec, 00:58 UTC)
- [x] Landing starters are four: Digital bank, Esusu & Akawo, Remittance, Crypto exchange.
- [x] Digital bank: saved recipients ("Send again") and a monthly spending summary; a transfer with no kept type now counts under Transfers. Rule tests pass; tried in practice.
- [x] Crypto exchange: the app opens on what the customer's coins are worth, with Buy, Sell and Receive one tap away; a brief that describes one becomes a crypto product with crypto switched on. Rule tests pass; tried in practice on a phone-sized screen (open wallet, worth shown, Buy opens).
- [ ] Crypto exchange not exercised: a real buy or sale from the new home screen (the forms themselves are the existing ones).
- [x] Target savings: built, see the top section.

# Remittance: money from abroad (30 Dec, 23:55 UTC)
- [x] Customer app of a remittance product opens on money from abroad: make a link (optional dollar amount, who, what for), share it, watch it arrive and be paid out; bills, Send and Add money stay on the home screen.
- [x] Sender's page at /send/<link>: who is being paid (first name and one letter), about how much naira, pay by card or bank through Onramp or send USDC on Polygon to the link's own address (copy and QR), then progress by itself.
- [x] Built on the existing payment request and crypto sale, so naira goes only to the asker's own bank account and one request is sold once.
- [x] A founder's brief that describes remittance makes the product a remittance one; John (version 15) and the receptionist say it is stablecoin-powered and never claim foreign bank transfers.
- [x] Checked: 10 rule tests, and the practice app on a phone-sized screen (make a link, no real link shown, money arrives, balance and activity move, bills still there).
- [ ] Not exercised: any real request, a real card or bank payment through Onramp (its page asks the sender to sign in, so the pre-filled address, coin and network were not seen past that point), dollars really arriving and the naira payout. Needs publishing and a live remittance business.
- [ ] Not built: the owner's dashboard view of requests; "Send abroad" as its own screen (today it is Crypto: buy, then send); Onramp alerts (no secret from Onramp yet; arrival is proved by the wallet's own deposit).
- [ ] Open risk to settle with a first real payment: Onramp must deliver USDC on Polygon to the link's address; the page tells the sender to check coin, network and the address ending before paying.

# Thrift groups: first custom product type (30 Dec, 20:55 UTC)
- [x] Customer app: Thrift card, start a group, join code, leave before start, creator starts the rounds, pay a round with the PIN. No pooled money: each payment goes straight from the payer to the member whose turn it is.
- [x] Switched on per business (on for Queens Savers); a founder's brief that describes thrift switches it on at build.
- [x] Checked: 13 rule tests, a database self-check of every rule on made-up records (undone), and the Queens Savers practice app on a phone-sized screen (create, start, "your turn" only on its day, skip, pay once, wrong PIN refused).
- [ ] Not exercised: a real payment between two real customers (needs a live business and the published app).
- [x] A thrift product's customer app opens on thrift (what to pay now, your groups, new group, join), with the balance under it and no bills row (30 Dec, 21:10 UTC).
- [x] Business owner's view: Customers, Groups (how each group stands, overdue first, rounds and who has not paid). Read only.
- [x] Own domain name (owner, 30 Dec 21:08 UTC): website at theirname.com, signed-in app at app.theirname.com. One name typed, two records shown, each checked until live; the short Quarter link follows the app once it is live. Rule tests pass; routing tried on this computer with the practice business (then put back).
- [ ] Own domain name not exercised: a real domain name end to end (needs publishing, a live business with a built website, and its records added), and the two-record card on the Connect screen was not seen signed in.
- [ ] Remaining product types, in the owner's order: remittances, crypto, neobank, marketplace/escrow, cooperatives, target savings, payroll, rewards. Micro-lending left out for now (owner, 30 Dec).

# Assistants on every build (30 Dec, 19:55 UTC)
- [x] Removed the misleading "Ready on the web, share it today" line from the ready card.
- [x] Every built website ships with the business's own assistant and its address is listed with Custard AI at delivery; rule tests pass.
- [ ] Not exercised: a real build carrying the assistant (needs publishing, then a new build). Queens Savers' current website was built before this.
- [x] Owner's Build vision agreed and started with thrift; see the thrift section above.
- [ ] A separate receptionist staff member per business (distinct from support) needs Custard AI to create one; today one staff member does both.

# Quarter product positioning (30 Dec, 11:01 UTC)
- [x] Apply the approved mature tone to setup, path switcher, public product pages and search descriptions.
- [x] Checked all three expanded setup choices with a temporary test account, landing panels, product pages and search titles at 430 and 1280. Rewards stays last. Registration and live delivery were not submitted; behavior unchanged.

# Quarter search discovery (30 Dec)
- [x] Clarify public starting choices and search descriptions without changing addresses or solution order.
- [x] Add Rewards to the existing sitemap and truthful Quarter business/site information.
- [x] Checked ten public pages: unique search tags and canonical addresses, truthful business/site information, no legacy author; sitemap includes all nine product/solution pages. Choice panels, menu descriptions and Rewards navigation passed at 430 and 1280.
- [ ] Search Console measurement awaits a separately authorized Google connection.

# Rewards public solution (30 Dec)
- [x] Add Rewards to public navigation, solution page and landing services.
- [x] Checked at 430 and 1280: cashback and referral walkthrough, FAQ, landing link, solution menu and no sideways scrolling.

# Workspace setup simplicity (30 Dec, 08:46 UTC)
- [x] Replace radio choices with compact expanding rows and explain each starting flow clearly.
- [x] Shorten surrounding text; browser checked at 430 and 1280 with a temporary test account: one open choice, switching, keyboard, reduced motion, no sideways scrolling. Registration was not submitted.

# John knows everything, receptionist on public pages (30 Dec)
- [x] Co-founder guidance version 8: rewards, cashback, referrals, promo codes, key controls, prices, individual accounts only; Rewards and Services tabs and a rewards report. Sent to the four linked businesses and read back.
- [x] Receptionist: full public knowledge saved in Quarter's own Custard AI workspace and read back; chat button on every public page, off the dashboard, bank, pay and sign-in screens; it can take visitors to sections, product pages and sign-up.
- [x] Checked: 26 rule tests, public pages at 430 and 1280 pixels (button shown, five navigation requests answered, sign-up opens without the button).
- [ ] Not exercised: a real conversation with the receptionist or with John (what they actually say), and John opening Rewards on the live dashboard, which needs publishing.
- [ ] Parked by the owner: company accounts for a business's customers, until personal accounts work end to end.

# Rewards completed end to end (30 Dec)
- [x] Services: a Rewards group with two separate switches, Cashback and Referrals; no master switch.
- [x] Cashback on crypto buys and sales and dollar card loads; streak bonus; cashback on cards that spend from a bank account.
- [x] Referrals: one-time reward plus ongoing earnings each time the friend pays.
- [x] Promo codes, automatic share of earnings into the pool, WhatsApp share, reward alerts to a business's own server.
- [x] Checked: 38 rule tests, a database self-check of every new rule on pretend payments (undone afterwards), the Services and Rewards screens as a new test business and the customer rewards screen in practice mode, at 430 and 1280 pixels.
- [ ] Not exercised: a real payment by a real customer earning each reward, a promo code entered in a live app, a real card payment alert, and an alert arriving at a business's server. They need a live business and the published app.

# Key controls and security pass (30 Dec)
- [x] Launch and Build: developer access off by default; turning it on gives read-only keys first; turning it off switches off every key. Embed keeps keys on.
- [x] Per key: read only or full access, allowed internet addresses, requests a minute, daily naira sending limit; all changeable on a working key.
- [x] Crypto alerts must be recent as well as rightly signed.
- [x] Wallet-to-own-bank double withdrawal: already blocked by the database's wallet guard (proved with three overlapping withdrawals on a throwaway copy); nothing changed.
- [x] Checked: 27 rule tests, the Keys screen in a browser as a new Launch business (phone and desktop), and a real key against the limits (read only, address list, 2 a minute, daily limit set aside and given back).
- [ ] Not exercised: a real crypto alert from the provider against the 10-minute rule (none has arrived to compare its time format).

# Quarter Rewards: cashback and invites (29 Dec)
- [x] Rewards pool per business: earnings moved in free, bank transfer with Quarter's 1% fee; never below zero.
- [x] Cashback rules and invite rewards given by the database when a payment succeeds; taken back if the payment is undone.
- [x] Customer app: Rewards card and screen, invite code and share, move to balance; practice mode plays the business's own rules.
- [x] Business dashboard: Money → Rewards (pool, add to pool, rules, rewards given); low-pool email.
- [x] Checked: database self-check of every rule (rolled back), server path with a pretend customer (earn, read, move to wallet), dashboard and practice app in a browser at 430 and 1280 pixels.
- [ ] Not exercised: a real bank-transfer deposit, a move to a real bank account, the cashback line on a real payment's details, and the Rewards screen for a signed-in real customer. They need a live business and the published app.

# Venture-mode Build flow (29 Dec)
- [x] Immediate venture intelligence and path synchronization.
- [x] Private versioned approved briefs, signed notices and pre-build readback.
- [x] Shared landing/dashboard composer and clear approval/build states; no step shown until the saved product and brief are read.
- [x] Tests, signed delivery, phone/desktop checks and independent review (two high findings fixed).
- [x] A test business went from a signed approval to a built website online; Quarter's quality check then held it for the owner's review, as designed.
- [ ] A real approval tapped inside a conversation with the intelligence has not been exercised; it needs Custard AI's venture version and Quarter to be published.

# Build flow cleanup (29 Dec, evening)
- [x] No made-up idea saved at registration; the ready-made sentence already saved for earlier sign-ups is ignored on screen and refused as a build brief.
- [x] Build is two steps with one white button each (Save idea, then Build my website); Services and Go live are quiet rows; Switch sits in the top bar beside "Test mode · 0/10 accounts"; phone preview is one row on a phone.
- [x] Browser check as a test business starting from Josh pay's state at 430, 344 and 1280 pixels: both steps, Change, switching to Launch and Embed and back, bottom bar clearance, no sideways scroll.
- [ ] Not exercised: tapping Build my website (it starts a real build), and the building and ready screens.

# Partner dashboard: one flow per product (29 Dec)
- [x] Save each business's chosen path (Launch, Build, Embed); work it out for existing businesses; switch allowed only while testing.
- [x] Home shows only the chosen path's steps in test mode; balance and tiles appear once live; no "connecting" box and no provider name.
- [x] Set up: Services is its own tab, Embed opens on Connect, Launch and Build see Domain without developer parts on top.
- [x] Notes only for live businesses, crypto note only with crypto on, current screen names.
- [x] Browser check as a new test business: registration, the three flows, switching, Services tab and Embed opening on Connect, at 430 and 1280 pixels. A live business and an already connected one were not opened in a browser.

# One credit: Custard AI spends from Quarter
- [x] Quarter side: signed balance, spend and refund requests; spend refused when credit is short, once per reference; reserve cover not charged again after a business switches. Tests and a cancelled trial passed.
- [ ] Custard AI side (other project): stop automatic top-ups and the local balance for Quarter-linked businesses and charge Quarter directly. Waits on the owner pasting the message into Custard AI.
- [ ] Publish Quarter so the live address answers the new requests.

# Real app pictures on product pages
- [x] Replace Launch’s invented app and Build’s generic app card with photographs of the actual app using practice data.
- [x] Check image loading and layout on phone and desktop: all three screenshots load and switch at 430 and 1280 pixels, without overflow.
- [x] Fold Launch’s repeated “Start earning sooner” section into the opening three-point strip, keeping its fuller wording.

# Standalone card and John
- [x] Centre virtual cards; practice-mode checks passed at 344 dark, 430 light and 1280 light.
- [x] Expand John’s knowledge and correct misleading public-helper claims; all four linked businesses read back the new private guidance intact.
- [x] Verify saved guidance is complete before counting it as sent; 19 tests passed, including preservation and retry. Independent review clean.
- [ ] Live John conversation has not been exercised. Card/public-helper changes and automatic future guidance sync wait for publishing; current linked Johns already have the knowledge.

# Quarter public pages and navigation
- [x] Group desktop and phone menus into Products and Solutions, with keyboard access and shared footer links.
- [x] Create three product and four solution pages in Quarter’s existing style, with interactive help on Launch and Build.
- [x] Add unique titles, descriptions, social metadata and canonical addresses; publish-ready sitemap and corrected robots reference.
- [x] Browser checked all seven pages at 430 and 1280 pixels: no horizontal overflow, metadata, menus, FAQs, helper, card selection and Embed stage. Build clean.
- [x] 28 Dec: folding phone menu, Identity & Compliance page, use cases on all eight pages, account and identity showcases, business-first wording; checked at 430 and 1280.
- [ ] Published search indexing waits for publishing and search engines crawling the new pages; indexing or rankings cannot be guaranteed.

# Generated website design quality
- [x] Coherent Quarter brief: photographs only, no financial mock screens or owner setup copy; selected look and layout reach the first pass.
- [x] Remove unrelated seeded personality when a look/layout is chosen; correct sans-serif fallbacks.
- [x] Mandatory phone and desktop first-screen measurements; wait for fonts and visible images.
- [x] Review completion distinguishes failed/malformed responses and incomplete width coverage from clean results.
- [x] Deliver clean reviewed Quarter sites; hold findings for explicit owner action, never automatically rewrite or deliver them after retries.
- [x] Add owner Deliver / Send back controls, current-revision checks and effort-based pricing.
- [x] Browser probe passes all ten phone/desktop cases and catches the original Toluwase defects without flagging Monexa; 179 related tests passed. Independent review finding fixed and covered through the real mover.
- [ ] Owner review screen browser check: requesting owner has no matching app account; server release/correction behavior is tested with fixtures. No fresh AI-generated website was commissioned.
- [ ] Live activation: next app publish and existing Deploy Petal Builder workflow. Existing customer websites are unchanged.

# Quarter identity and product clarity (27 Dec, 13:21 UTC)
- [x] Fix the naming cause for future Quarter-built websites without changing or re-shipping Toluwase's existing website. Saved business identity overrides an inferred description; ordinary project titles are preserved.
- [x] Use the current landing page for link previews; point Monex's product button at https://usequarter.com/bank/monex and preserve its separately saved website.
- [x] Add a read-only included-services line; checked as Monex's owner at 430 and 1280 pixels, naming and product tests pass, review clean.
- [ ] Live use of the naming correction waits for the next app publish and the existing builder deployment workflow. No customer site was regenerated or re-shipped.

# Monex connected experience (27 Dec, 13:07 UTC)
- [x] Record confirmed manual launch payment and existing website without replacing it.
- [x] Show connected/Petal-built products without a setup prompt; keep optional tools folded.
- [x] Checked Monex’s connected view and unlocked domain editor as its owner at 430 and 1280 pixels; 21 connection/launch tests pass and review is clean. Existing website does not resolve from this environment; no hosting or DNS was changed.

# Quarter landing cleanup (27 Dec, 11:54 UTC)
- [x] Remove duplicate wheel and closing actions, shorten the foundation.
- [x] Put payment and crypto actions below previews, card selection below the deck.
- [x] Make the payment picture directly interactive and check phone and desktop layouts.

# Quarter audience and journey update (27 Dec, 11:43 UTC)
- [x] Bring the wheel after the trust bar with the owner’s heading and paragraph.
- [x] Use Fintech app, Crypto wallet and My own idea as three compact starters; show active standalone and embedded experiences.
- [x] Raise the wheel’s illustrative payment amounts, keeping them distinct from earnings.
- [x] Checked order, starters, amount display, Launch/Embed, reduced motion and activity animation at 344, 430 and 1280 pixels; four existing sector tests pass.

# Quarter landing story (27 Dec, 11:12 UTC)
- [x] Rewrite the page around launch, build and embed, with clear next steps and no setup prompt wording.
- [x] Move earnings up and replace its illustration with a tactile interactive revenue example. Figures are illustrative, never real revenue or guaranteed returns.
- [x] Checked at 344, 430 and 1280 pixels: two-line headings, order, no overflow, earnings autoplay, keyboard slider, example selection, reduced motion and existing-product account destination. Build clean; 18 relevant tests passed.

# Quarter wording cleanup (27 Dec, 10:41 UTC)
- [x] Replace product-as-bank labels across the dashboard, sign-in, setup, previews, invoices, emails and setup messages; keep real bank terms accurate.
- [x] Build clean; 95 existing tests pass. Sign-in wording and landing legal disclosure checked in the browser. Signed-in dashboard not checked: the requesting owner has no matching app account.

# CreatorOS readiness (27 Dec, 10:20 UTC)
- [x] Top of the front page placed like the owner's reference; headline "Build or embed financial products." Seen at phone and computer sizes.
- [x] John (cofounder) as a planner inside Quarter's defined services; front page and dashboard helpers reworded. Reaches each cofounder when its business next opens the dashboard after publishing; not seen in a real conversation.
- [x] Setup prompt: progressive, customers first, getting paid for every business, keys and alerts explained. Read on screen with a temporary test business (removed).
- [x] Set up, Connect: keys, alerts and allowed websites one tap away with their state. Tried at phone size with the same temporary business.
- [x] First $20 of credit paid before a business goes live (owner, 27 Dec); $20 is the smallest purchase; no paid setup package. Rule tested in a practice database; no real payment made.
- [ ] Publish, so the live Credits screen stops offering $10 (now refused) and the new wording goes live.
- [ ] CreatorOS: creates its account, saves its website under Websites, makes a key; its existing Custard AI workspace is linked by Custard AI (automatic only if it signs up with the same email).
- [ ] A new business sees no setup prompt until it saves a short name on Connect.

# Quarter finish (26 Dec, 11:44 UTC)
- [x] Natural landing wording and clear new/existing product journeys
- [x] Dollar card offer marked Coming soon; rectangular page controls
- [x] Owner screens for unmet requests and unclear Connect payments
- [x] Builder and cofounder instructions match the two journeys
- [x] Checks, review and handover with owner actions (tests pass; independent review clean; desktop and phone checked with a temporary owner)
- [ ] Publish the website; new wording and cofounder guidance reach the live dashboard after publishing.
- [ ] Live builder deploy: prepared here; live health still reports 22 Dec. Needs the owner’s existing Deploy Petal Builder workflow after this commit reaches main.
- [ ] Owner-funded small payment, payout and refund after publishing; no real money was moved.
- Waves 3 and 5 remain paused by the owner.

## Custard AI's reply of 26 Dec 2026
- [x] Guidance sent to every new business by itself (and when the wording changes)
- [x] Get paid tab added for co-founders; saved for Monex, PayNaija and KeshPay
- [x] Monex and dollar cards: owner chose Coming soon (26 Dec); reply to Custard AI updated for the owner to send

# Refund safety, branded checkout and the revenue story (26 Dec, 10:30 UTC)
- [x] A refund can no longer send out money that was already paid out: refused unless the business's Connect balance covers it; payouts and refunds of one business are reserved one at a time. Run in a practice database (5 checks).
- [x] Amounts a payer is asked to send are whole naira; the refund form asks for the payer's bank whenever the bank's record did not name it.
- [x] Pay page redesigned: the business's logo or letters and colour, three steps, a receipt, "Secured by Quarter". Seen on a phone and a computer, light and dark; a real account was opened on the test business, no money sent. Not seen with a real business logo (no business with a logo has a link yet).
- [x] Front page retold around earning: new headline, "Get paid" section, earnings, ladder, only built things shown; fifth starter "Get paid". Seen at phone and computer sizes. Share picture retaken.
- [x] Guides and the copy-and-paste prompt know payment links and Quarter Connect, say plainly what is not offered, and keep the topic as unmet demand.
- [x] Owner can read unmet demand on Businesses → Requests (topics only).
- [x] Website builder instructions updated for finance-anchored products, links and splits; deployment waits separately above.
- [ ] Custard AI must take the new story into each business's cofounder: note written in Files, for the owner to send.
- [ ] Wave 3 (referrals, cashback, push) and Wave 5 skipped for now by the owner.

# Wave 1 finish, payment links and Quarter Connect (26 Dec, 10:00 UTC)
- [x] Late provider alerts never reopen or swap a finished payment; reserved sends settle only from the provider's record.
- [x] Deposit and settlement alerts kept and re-sent until accepted; a cut-off provider event is handled again without booking twice.
- [x] One earnings rule in the database for balance, statement, weekly comparison and the owner's totals (pending kept apart).
- [x] Swap quote fees kept with the quote and used at confirmation.
- [x] Payment links with QR codes and a public pay page (bank transfer). A real account was opened from the pay page on the test business; no money was sent.
- [x] Quarter Connect: sellers, splits, 24-hour default hold, release, disputes, single and batch payouts, refunds, automatic payouts, alerts, owner's waiting list (API).
- [x] Dashboard "Get paid" screen. Links and Rules checked on screen with a test-mode business; Payments, Sellers and Payouts tabs not seen on screen (they need a live business with a payment).
- [x] Money rules dry-run in the database with made-up records and undone (confirm once, hold, release, payout, refused payout, refund, refused refund, over-refund).
- [ ] One real payment through a link, then a real payout and a real refund: waits on publishing and the owner sending a small transfer.
- [ ] Whether the bank's record names the payer's bank (needed for a refund without asking for the account): seen only on a real payment.
- [ ] Sellers are identified by their bank account name only; a fuller identity check for sellers is the owner's decision.
- [x] Owner’s Payment review screen reads unclear Connect payouts, refunds and held reviews; confirmed results use the existing handler and never resend money.
- [ ] Wave 3: referrals, cashback, push notifications. Wave 4: landing story and build brain. Wave 5: later roadmap.

# Temporary card details for KeshPay and Monex (25 Dec, 18:27 UTC)
- [x] Scoped, recorded, non-stored direct reveal with an off switch (`SUDO_DIRECT_REVEAL_ENABLED=false`).
- [x] Customer ownership and PIN checks kept on Quarter's screen; partner instructions given in chat.
- [x] Tests, compilation and independent review passed; real card read through the fixed-address connection returned all three fields (shape only, nothing shown).
- [ ] Live partner-app use waits on publishing and their app updates.

# Automatic card cash return (25 Dec, 16:16 UTC)
- [x] Return the withdrawn cash from the cards account to the main account before crediting the company float.
- [x] Reserve each return once, reconcile uncertain answers without resending, and show returns on the owner money desk.
- [x] Payment safety tests (59), compilation and independent review passed; owner return display checked with example records on desktop and phone. No real money moved.
- [x] Full regression suite: 3,367 tests passed across 322 files.
- [ ] Real cash-return test: waits on an authorized withdrawal after publishing.

# Card withdrawal and AfriGo pause (25 Dec, 16:00 UTC)
- [x] AfriGo paused for every business and on the card request screen; Verve only. Cards already made keep working.
- [x] Taking money off a company-float card back to the float: ₦50 out of the amount, a business may add its own. Works on a frozen card, so a lost card can be emptied and closed.
- [x] Tested with a pretend database, and dry-run on a real card's balance with everything undone. No real withdrawal made.
- [x] Automatic cash return now replaces manual moves; uncertain transfers wait for confirmation.
- [ ] Prepaid cards (none exist today) cannot be withdrawn from yet.
- [ ] KeshPay to add the withdraw call to its app.

# Card gaps closed (25 Dec)
- [x] Limits and where a card works (business API and the customer's card tab, PIN to save). Quarter adds no category of its own.
- [x] Refused payments with a plain reason: new list for businesses, shown in the customer's card activity.
- [x] Reporting a payment: file, list, amend; one report per payment.
- [x] Online sign-in step and starting PIN by text (business API).
- [x] Closing a lost or stolen card; refused while it holds money or a load is pending.
- [x] 843 money and card tests passed; read-only routes checked against a real card; customer screens seen at phone size with an example customer.
- [ ] No real limit change, report, PIN text or card closure was made. Waits on a real card the owner is willing to change or close.
- [x] Money left on a lost company-float card: freeze, take it back to the float, then close.
- [ ] AfriGo card fee not yet seen on a real payment (AfriGo is paused until then).

# Combined card fee (24 Dec, 21:01 UTC)
- [x] Set the live card purchase rule to ₦20; preserve historical charges.
- [x] Return one combined card fee and short wording in card activity, alerts and general partner card ledger records; no internal allocation fields.
- [x] Fee and contract tests passed; build OK. No real card purchase made for this change.

# Crypto limits and landing clarity (24 Dec, 16:29 UTC)
- [x] Check Quidax Exchange Open API docs and non-executing live quotes; keep instant swap, external send and Ramp limits separate.
- [x] Add current quotation eligibility before buys and sells, including auto convert; small deposits stay in the wallet.
- [x] Add send minimum baselines, live network/fee checks and readable customer explanations. Quidax publishes no complete live send-minimum endpoint; the published table omits USDT. No minimum is invented for it.
- [x] Reserve unclear top-ups until confirmed, including a database guard; explain the hold on the owner money desk.
- [x] Mention the standalone wallet and auto convert in the landing crypto story and connection prompts.
- [x] Verified financial regression suite (901 tests), compilation and actual desktop/phone landing interaction. Independent review returned no critical/high findings.
- [ ] Real deposit through conversion to bank: waits on a real customer and funded wallet.

# Auto-convert, crypto autopilot, crypto widget and prompts (24 Dec, afternoon)
- [x] Auto-convert for every coin that can be sold (USDT, USDC, Bitcoin, Ethereum): business switch on Set up, customer switch in the wallet, payout account in the customer's own name. Tested with a pretend bank and crypto account. No real deposit yet.
- [x] Autopilot, on from the first sale: sold coins swapped to naira at the crypto account, the main account topped up with only what is missing. Tested the same way; the crypto account's bank list, past payouts and a live price were read for real on 24 Dec. No real swap or top-up yet.
- [x] Owner's Float screen: autopilot switch and what it did. Not seen on screen (needs the owner's sign-in).
- [x] Frosted wallet stage with the live Receive, Convert, Cash out journey, in the bank's Crypto tab and at ?view=wallet. Seen with an example customer at three sizes; not with a signed-in customer.
- [x] Copy-and-paste prompts updated for auto-convert, live status and modern app quality.
- [ ] One small real deposit with auto-convert on, watched through to the bank. Waits on a real customer with crypto and a bank account.
- [ ] Buy and sell inside another site's page (a framed widget). Still a page to link to or open in the app; framing a page where people type a PIN needs your decision.

# Crypto landing redesign (24 Dec)
- [x] Replace the static coin box with a frosted motion scene and Receive, Collect, Cash out story.
- [x] Checked the actual /quarter page at 1280px, 430px and 344px: asset selection, all three steps, automatic progression, reduced-motion still start, no sideways overflow and Start with a wallet navigation. Compilation passed. No financial behavior changed.

# KeshPay login and float emails (24 Dec)
- [x] Change sign-in email to support@keshonline.com without changing the password.
- [x] Send a branded paid invoice and receipt for confirmed float top-ups, with durable retries. Tested with simulated email delivery; a real new top-up is not yet exercised. Publish for automatic emails.
- [x] Send low-float reminders once per dip below ₦2,000; 29 related tests passed. Resend accepted KeshPay’s first reminder to support@keshonline.com; repeat sent nothing. Publish for automatic background checks.

# Modular service signup and compact landing (24 Dec)
- [x] Compact crypto and stablecoin wallet story; multicurrency stays Coming soon.
- [x] Carry program choice through signup, studio, connection prompts and assistant state.
- [x] Verify program persistence, ownership and legacy compatibility. Real temporary-account signup, reload and service changes checked; focused customer views checked with simulated answers. No real card, deposit or payment made.

# Cards finished, crypto wallet built (24 Dec)
- [x] Owner's Float screen (Businesses → Float): the cards account number and what it holds, read live. Read live 24 Dec: ₦2,468.25 at the bank and ready for cards. Not seen on screen (needs the owner's own sign-in).
- [x] A float business (Keshpay) gets Money → Cards: the float, the card price, adding money by bank transfer with a live "received", and its cards a page at a time. Not seen on screen; no transfer was sent.
- [x] Keshpay is set to cards only; what a business has not switched on sits under "Add more" in Set up → Brand.
- [x] "USDC on Arbitrum" now gets its own Arbitrum address (asked from the real provider 24 Dec: it answers ARBITRUM), kept per customer.
- [x] Selling crypto for naira: coins first, naira to the customer's own account, waits as "being processed" when naira is short and is paid by itself once it is in; you are emailed. Tested with pretend bank and crypto answers (22 tests) and a practice run in the real database. No real sale made.
- [x] Crypto payment requests with the business's own reference and notes, each on its own address; alerts kept and retried until the business accepts them. Tested the same way. No real deposit received.
- [x] Customer's bank: Sell with a four step tracker, Receive with a network choice, USDC added. A buy and sell only page at /bank/<name>?view=ramp. Not seen on screen (needs a signed-in customer with crypto).
- [ ] A real card: issue one, load it, pay with it. Waits on money in Keshpay's float and a real verified cardholder.
- [ ] A real crypto deposit and a real sale. Waits on a real customer with crypto switched on.
- [ ] Moving money from a card back to the float. Not built: it needs a card-provider transfer I have not proven with real money.
- [ ] Buy and sell inside another site's page (a framed widget). Today it is a page to link to. Framing a page where people type a PIN needs your decision.
- [ ] Turning the coins into naira automatically at the crypto provider (today you do it by hand; the Float screen and the email say how much).

# Wallet redesign and uncluttered motion (22 Dec)
- [x] Replace balance cards with a large physical wallet and currency passes.
- [x] Remove standalone pause controls throughout the landing page.
- [x] Check desktop, phone, automatic motion and reduced motion.

# Landing cards, crypto and wallets (22 Dec)
- [x] Reorder sections and mark dollar cards Coming soon.
- [x] Add animated multicurrency wallet deck including euros and pounds.
- [x] Desktop and phone checked: section order, USD card status, euro and pound selection, autoplay, pause, menu link, no sideways overflow and reduced-motion paused start.

# Credits power the app (22 Dec, afternoon)
- [x] Agreement has a Credits part (version 2026.2) and the Monex handover page has "What credits power"; fresh PDFs in Files.
- [x] Running a live business's app takes 0.7 credits for each day its customers use it, once per day; quiet days and test mode are free. Rules tested in real PostgreSQL. Starts when the app is next published.
- [x] Low credit notice now goes out under 20 credits.
- [ ] Not seen: a real day's charge on the Credits screen (needs publishing and a day of use).

# Agreement, signing step and Monex handover (22 Dec)
- [x] Monex handover page (PDF in Files) with both logos and its sign-in. The sign-in itself was not tried.
- [x] Service agreement in plain words, for a company or an individual, signed by Dr. Ike Madu for Quarter. Two sample copies in Files. Not read by a lawyer.
- [x] After approval: sign on screen, then go live (ready-made bank) or get the invoice (built product). Live businesses such as Monex are asked to sign on Home. Tried 22 Dec as a temporary owner with three temporary businesses (removed): drawn and typed signatures, company and individual, signed copy downloaded, phone width.
- [x] Go-live application takes a company or an individual (no CAC number or director for an individual). Tried up to the last step, not sent.
- [x] Businesses → Agreements for Quarter's owner, each downloadable, with the live businesses still to sign. Not seen on screen (needs the owner's own sign-in).
- [x] "Tell Quarter" on Home emails Quarter's owner. The form was opened; no message was sent.
- [x] Dashes removed from Quarter's screens. Petal's own builder emails were left as they are.
- [ ] Not tried: the approval email and the signed-copy email in a real inbox; a built product signing and receiving its invoice on screen (database rule tested).
- [ ] The assistant logging a problem to Quarter by voice needs Custard AI; today the owner types it under "Something wrong?".

# One invoice path for every Quarter payment (22 Dec)
- [x] Own domain name, product launch and credits each open a numbered invoice, paid by bank transfer only; the paid PDF is the receipt. Pay-from-credit code removed.
- [x] Money → Invoices for a business; Businesses → Invoices for Quarter's owner; each downloadable.
- [x] Database rules run in real PostgreSQL: one payment pays one invoice once, a second transfer is held, wrong amount leaves it open.
- [ ] Not tried with real money: a real bank transfer paying any invoice, and the receipt email in a real inbox.

# Partner dashboard redesign (22 Dec)
- [x] One frame for every screen: side menu on a computer, top bar and glass dock on a phone. Five places: Home, Inbox, Customers, Money, Set up.
- [x] Money = Earnings, Payments, Cash out, Credits. Set up = Brand, Prices, Team, Connect, Account. Cash-out moved off the first screen into Money.
- [x] Home is a glance: balance card, four tiles, notes, studio. Shorter, plainer wording on every business screen; lighter type; sliding tabs and gentle motion.
- [x] Tried as a temporary test business (now removed) at 344px and 1280px: owner walk-through of the menu, Money and Set up tabs, old links into settings, Ask; a team member sees only Inbox, Customers, Payments.
- [x] Studio, store guide, Quarter's own Businesses and prices screens redesigned to match: compact studio controls and bank preview, six tappable store steps, shorter copy, clean business views and inline price/business editors.
- [x] Tried 22 Dec at 1280×1800 and 344×900 with a temporary owner and business (both removed): all six store steps, real store screenshots, every owner view, business controls opened and cancelled, and price editor opened and cancelled. No page errors or sideways overflow.
- [ ] Not exercised for real: store account connection or package sending, adding a business, changing a business's status/share, or saving a price. No live setting was changed during the visual checks.

# Team members and support inbox (22 Dec)
- [x] A business adds its own people in Settings → Your team, as Support or Operations (no compliance role: that is Quarter's). Each is emailed and joins the first time they sign in with that email. Up to 25.
- [x] Support sees Inbox and Customers; Operations also sees Payments. Neither sees earnings, cash-out, keys, prices, settings or the co-founder; every other dashboard action refuses them on the server.
- [x] Inbox tab: customers waiting for a person, with a count; open one, see who they are and their balance, reply, close. The team is emailed once when a customer starts waiting.
- [x] Customer side: "Message <business>" under Me in the bank, with a dot for a new reply; for a business's own app, three calls (read, write, mark read) and a `support.reply` alert to its server.
- [x] The assistant can open the message box with a summary for the customer to send (`message_team`).
- [x] Tried 22 Dec with a temporary test business, now removed: owner, support and operations in the dashboard; the customer's three calls read the team's replies, mark them read, save a message once on a repeat, and refuse another business's customer.
- [ ] Not tried for real: the invite and customer-waiting emails, the `support.reply` alert, and the message sheet inside the bank.
- [ ] PayNaija's two secrets (22 Dec): its app asks for a live key and a signing secret; both are made on its Quarter dashboard under Connect (Keys, and Alerts to your server with its alert address). Waits on the owner or PayNaija doing it signed in.
- [x] Written 22 Dec: the request to Custard AI for the hand-over, and the paste-in instructions for PayNaija's and Monex's own apps (both in Files). Waits on them.
- [ ] Custard AI must add `message_team` to Tari and each bank's assistant before the hand-over happens by itself; until then the customer opens "Message <business>" themselves.
- [ ] PayNaija's and Monex's own apps must add the three support calls for their customers to see replies there.

# Quarter trial and store journey (22 Dec)
- [x] Ready product starts a durable 14-day trial; new deliveries include a Pages worker that enforces expiry on stable and immutable addresses. Unpaid branding is injected there and payment removes it. No older products existed at migration time.
- [x] Unpaid built products have a ten-customer guard before providers and a serialized database insert guard; existing customers and money are preserved. Ready-made banks are unchanged.
- [x] Day-12 and expiry reminders use the existing Resend sender and watchdog with durable completion and retry windows. WhatsApp is untouched. Actual delivery of a trial email was not exercised.
- [x] Connect → Publish your phone app: six calm steps, saved owner details and account confirmation, explicit undelivered package/artwork states, store-policy links and update limitations. Phone and desktop checks passed as a temporary test business, including reload retention.
- [x] Automated trial, cap, worker, payment and reminder checks pass. The running public gate and Studio were checked expired and reactivated with a test fixture; no actual payment or build was sent. Agent bundle regenerated and version bumped.
- [ ] A real gated Pages deployment and a real trial email have not been exercised. The app must be published for the new access endpoint; the builder must run the current bundle before any real-build proof.
- [x] Store screenshots: five or six per business, chosen from what it offers (cards, crypto and dollars only when it has them), in upload order; drawn and saved in a Chrome-type browser as a temporary test business on 22 Dec (not re-run in a Safari-type browser). Earlier: Quarter makes three from the bank's own real screens with an example customer, at Apple's and Google Play's sizes, each with an editable line. Drawn and saved in Chrome-type and Safari-type browsers as a temporary test business.
- [x] Play updates: every store package takes the next version number, so a second upload is accepted. Database rule, sample build file and recipe match checked; no signed package was built with it.
- [x] iPhone testing: the guide's iPhone step opens the product in Custard Go; Custard Go now also opens a bank on Quarter's own address.
- [x] Custard Go's screen and icon redrawn flat black and white in Quarter's look (no brown); tried at phone size in a browser, not on a phone.
- [ ] Custard Go on TestFlight: public link saved (22 Dec). New build 1.0 (202612221724) with the black and white screen and Quarter bank links was built and sent to Apple on 22 Dec; the builder reported the upload succeeded. Waits on the owner adding it to the public group in App Store Connect, and on Apple clearing it. Not yet seen on a phone.
- [ ] App Store package (sending a business's own app to Apple): not connected; needs the owner's decision on founders giving Quarter access to their Apple account.
- [ ] Signed Play package end to end: waits for the first business that pays to launch (owner chose not to add an owner-only shortcut, 22 Dec).
- [ ] Running the stores from Quarter (founder connects their Apple and Google accounts once; Quarter uploads packages, pictures and updates): discussed, not built.

## Banking motion polish (22 Dec)
- [x] Existing bank: brief non-blocking brand launch, spring-style auth entrance, one-time card entrance, floating rectangular dock, glass action sheets, desktop card tilt and PIN-gated detail reveal. Reduced-motion mode supported; money and identity rules unchanged.
- [x] Phone and desktop browser: launch dismisses, auth form stays usable. No email or payment sent.
- [ ] Signed-in card tilt, secure reveal, navigation and sheets: not exercised with a customer's session. No native-device frame-rate verification.
- [ ] Native generation remains paused; this change does not connect Quarter product builds to phone delivery or change Custard AI hand-offs.
## Owner controls on Businesses (22 Dec)
- [x] Each business: Manage switches it Live, Test mode or Switched off and sets the share it keeps (second tap confirms; going live from test mode needs the share and emails its owner). Approving moved here from the business's Settings.
- [x] Any customer: Put on hold / Release. On hold = signed out everywhere, cannot sign in, send, spend or change anything through the bank or the business's own app; money sent to them still arrives. The business sees "On hold by Quarter".
- [x] Quarter's prices screen: every service's price, bands included, changed on screen with a confirm step.
- [x] Every owner change is recorded with who made it. 12 rule checks pass.
- [x] Levels are never raised by hand (owner settled 22 Dec).
- [ ] Not seen signed in as Quarter's owner: the three new controls (needs the owner's account).
- [ ] A held customer's existing cards still work at shops: freezing them with the hold is not built.
- [ ] Still done outside the screen: deciding identity checks that wait for the owner, settling unconfirmed cash-outs and crypto orders, level limits. Reading helper conversations needs Custard AI to share them.
## Building a founder's product, and the owner's view (22 Dec)
- [x] Fixed both independent-review pricing findings: no premature lower-fee launch, no ready state before a valid price is saved.
- [x] "Build it" in the studio: Petal builds the business's own website from what its owner said, around its bank, in the background under Quarter's own building account. One per business, at most 25 new ones a day. The co-founder can suggest it; the owner says yes. 14 rule checks pass.
- [x] The build moves on by itself (the studio while open, the background check otherwise), tries each stage up to three times, emails the owner when it is ready, and emails Quarter's owner if it stops. The founder is never shown a fault.
- [x] Go-live price: a typical built product starts at $199.99 (owner confirmed); larger products step up to $499.99, $999.99 and $1,999.99. Price and readiness are saved together; missing work or price refuses payment. A product has its own once-only launch payment even when its bank address was paid earlier. Review regressions pass in embedded PostgreSQL.
- [x] Owner's view on Businesses: find any customer or payment across every business, a page at a time; each business's customer-helper activity, Quarter's reserve with Custard AI, and every built product. 5 rule checks pass.
- [ ] Not run for real: no product has been built yet. Building only starts on the live site, so it needs publishing and one real build (it costs real AI money).
- [ ] Not seen signed in: the build card in the studio and the owner's new sections (needs a real account).
- [ ] The built website is not yet moved onto the business's own address when it goes live; only the bank is.
- [ ] Phone app (link and QR code) for each built product: not built. The website-to-app service is on, but it bills Custard AI's account today and must be given Quarter's own before it is used.
- [ ] Test mode with pretend customers and money: not built.
- [ ] Custard AI must save the `studio_build` suggestion for each co-founder before John can offer it; until then the owner taps "Build it".
- [ ] The build server still runs the 13 Dec bundle; it must be redeployed for the newer version.
## Founder journey, end to end (21 Dec, night)
Everything discussed 21 Dec, in the order a founder meets it.
- [x] Front page box keeps what a visitor typed and attached through sign-in (built earlier today).
- [x] A new business is opened in Custard AI by itself once its owner has said what they are building: its own co-founder and its customers' helper, no fee. Safe to repeat; an owner who already has a Custard AI account sees "we are connecting it" and Quarter's owner is emailed once. 5 rule checks pass.
- [ ] Custard AI's opening step is live (owner confirmed 21 Dec; it answers Quarter's key). The first real founder shows it working end to end.
- [ ] Reply to Custard AI: yes or no to giving every new business's helper the customer banking actions; whether to set a monthly ceiling per business on reserve cover.
- [x] Reserve cover for new founders: Quarter covers, then takes it from that business's credit (owner settled 21 Dec).
- [ ] The co-founder's Quarter-only behaviour (finance only; talks about what is being built, never unrelated parts; one useful question at a time; domain and logo asked when they matter; never asks about compliance levels; design references only as a quiet optional field; says "infrastructure", never "rails" or a provider): lives in Custard AI's settings for each co-founder. Needs a note to Custard AI or their word on how Quarter sets it per business.
- [ ] Building the founder's own product by conversation (website, app, Quarter underneath, customer support), built in the background with "we will tell you when it is ready", continuing by itself after a fault and checked fully before the founder is told: not connected. Custard AI's venture mode must send the build to Petal and report back to Quarter.
- [ ] Phone app with every build, as a link and a QR code for testing: the phone app engine is switched off in this project (web only). Owner's say-so needed to switch it on for Quarter builds.
- [x] Go-live price for a built product: built 22 Dec (see above).
- [ ] Edits: free before going live and paid feature additions afterwards were discussed, not settled.
- [ ] Three ways in (build my own, the ready-made bank, add Quarter to an existing product) shown as clear separate paths: discussed, not built.
- [x] One place for the owner to oversee every business, its customers, payments and customer-helper activity: built 22 Dec on Businesses. Reading the conversations themselves is not there: Custard AI gives counts only.
## Front page box (21 Dec)
- [x] Headline is "Build intelligent financial products."; the box has round plus, mic and send buttons, a Camera / Photos / Files panel, and writes product ideas by itself until touched. Tried on a phone size: typing, panel, attaching, refusing a wrong file, sending to sign in with the words and file kept.
- [x] Share picture retaken with the new headline.
- [ ] Not seen signed in: the attached files listed in the studio after sign in (needs a real account).
- [ ] Publish for the live site.
## Customer email branding (20 Dec)
- [x] Monex optional customer receipts switched off; removing its email key alone did not disable alerts. Mandatory PIN and delayed-payment failure notices remain.
- [x] Business logos forwarded through both email senders into receipts and customer codes; text name remains visible when images are blocked.
- [x] Verified both sender paths and disabled receipts (63 tests), rendered receipt/code/no-logo emails on desktop and phone, and rebuilt the agent bundle.
- [ ] Publish logo changes for live emails.
## Monex handover: cards, revenue, lists (19 Dec, evening)
- [x] Naira cards are asked for tied to the customer's own bank account (Sudo owns Safe Haven; Sudo's create-card accepts an existing account). Each card records which kind Sudo really made; a tied card refuses loading, checked live before money moves. 12 rule checks pass.
- [ ] No real card has been issued yet (there are none in the system): the first one shows whether Sudo ties it to the account or falls back to a prepaid card. Needs one consenting Level 1 customer.
- [x] Missing airtime revenue found: Safe Haven took ₦97 for Monex's ₦100 airtime on 4 Dec and the ₦3 was never collected or shared. A background check now re-reads each bill for 7 days, records wallet bills' commission and collects a bank-funded bill's difference once. 8 rule checks pass.
- [ ] The 4 Dec airtime bill itself is older than 7 days, so the ₦3 is not taken from that customer by itself: owner's call.
- [x] Payments screen (page by page, period/service/status, one customer, find by reference, open a payment, download); Earnings links to it; Customers has levels, the business's own ID, wallet balance and limit, and a link to the customer's payments; cash-outs show five at a time; the owner's totals read every row. Tried in a browser as a temporary test business with 30 customers, 60 payments and 12 cash-outs, phone and desktop; test rows removed.
- [ ] Not seen with a live business: a wallet customer's balance and limit on the customer card (the test business was in test mode).
- [ ] Publish, then Monex goes live. Level 2 and 3 identity checks still fail until the Didit balance (−$0.14) is topped up.
- [ ] Owner's totals (admin statement) still leave bill commission out and count pending payments: offered, not built.
## Monex wallet handshake (19 Dec)
- [x] Level 0 customers have spend-only wallets: dynamic collections into Hashit's Safe Haven account, flat ₦100 deposit fee, hard ₦100,000 balance limit, bills and company dollar cards, receive but never send or cash out.
- [x] In-app recipient resolution and transfers: same business only, verified sending, Petal fee zero, partner keeps its own markup; reserve both sides before calling the bank, return uncertain work pending, settle both sides together and retry signed notifications durably.
- [x] Later bank account opening reuses Quarter's identity checks and preserves the customer and wallet balance; a verified customer may explicitly transfer remaining wallet money into their own account. Unknown opening attempts are never blindly repeated.
- [x] Monex's dollar receiving accounts are blocked server-side; dollar virtual cards remain available. Existing bank-less Monex customers are active wallets, with their verification level unchanged.
- [x] Independent review: rejected-transfer daily holds, provider-confirmed collection expiry, and retrying an unsaved wallet card refund are fixed and covered by regression checks.
- [x] Preview API checked using Monex's key: level limit, private wallet balance, unverified-send refusal, dollar-account exclusion, oversized deposit refusal, and required bank-opening inputs. No real money moved.
- [x] Approved outward bank-transfer safety: reserve before provider calls; bind keys to the payment; use globally unique provider references; return uncertain results pending; reconcile through Safe Haven's Transfer Status without re-sending. Fees are claimed once and unresolved fee calls are read, never charged again.
- [x] Bank-transfer review fixes: durable provider references win over caller-chosen keys, new reservations never use the legacy key fallback, and reconciliation recovers an unclaimed fee after principal success. Regression tests cover both findings.
- [x] All 421 checks in the affected 20-file Rails suite pass; database tests prove unique reservations and a single owner for concurrent fee claims. The handoff letter documents the corrected payloads, events, pending outcomes, fees and remaining joint-payment checks.
- [x] Quarter's payment results preserve pending status, distinguish bank reversals from untouched money, and no longer title unresolved bank or bill payments as confirmed. Compilation passes; no actual customer payment was used to exercise the screens.
- [ ] Publish the Rails changes, then Monex wires the corrected collections path and recipient-ID transfer payloads and runs joint real-payment reconciliation (deposit, bill, card, P2P, upgrade). The owner/Monex must authorize and fund these payments.
- [x] Current Safe Haven read access verified: the preview's bank-list request returned HTTP 200 and 718 banks. This confirms the configured read path works, not a payment or a whitelist entry in the provider dashboard.
- [ ] Joint authorized collection/payment verification: no provider collection, bank opening, or money transfer was executed in this pass.

## Quarter: going live end to end (18 Dec, night)
- [x] The launch fee is settled and built: $39.99 in credit to put a bank on its own web address, with the domain's own price always separate. Tried in a browser as a temporary test business: the studio shows the price, paying with $2 credit is refused with the exact figure, paying with credit takes $39.99 once and marks the business paid, a reload keeps it paid with no second button, and adding an own address before paying is refused. 8 rule checks pass.
- [x] Quarter's owner is emailed when a business asks to go live, once per business.
- [x] The studio counts the customer accounts a preview bank has opened against the settled limit of 10.
- [x] A review of the funnel found three real defects and all three are fixed and tried: the fee is now settled by one database call that locks the business's row, reads its exact ledger balance before taking anything, and returns the earlier result on a replay instead of charging or refunding again; a business with too little credit is refused with nothing written; and the go-live notice now goes to Quarter's owner instead of back to the person who just tapped the button.
- [ ] The 10-account cap is not yet reachable: a business in test mode cannot open customer accounts at all (sign-up opens only once Quarter approves), so the check in the bank's sign-up never runs. It needs the pretend-customers sandbox, or the owner's say-so to cap an approved bank that has not paid.
- [ ] Test mode with pretend customers and money: not built.
- [ ] Building a bespoke fintech by conversation (Custard AI's venture mode sending the build to Petal): not connected.
- [ ] The helper acting by itself (noticing problems, drafting offers): not built.
- [ ] The other dashboard screens (Customers, Connect, Settings, Credit, Earnings) still have the light look.
## Quarter dashboard: the studio (18 Dec, evening)
- [x] First screen is a studio: what the owner said (carried over from the front page and saved), a box to type or talk, switches for the added parts customers see (cards, crypto, dollars) and the customer helper, ask to go live, and the business's own bank in a phone beside it. Tried in a browser as a temporary test business at phone and desktop sizes.
- [x] A part switched off is kept out of a customer's bank at sign-in; a business with no saved choice keeps everything. 7 rule checks pass.
- [x] Asking to go live is recorded once and shown to Quarter's owner in Businesses.
- [ ] A bank in test mode only shows its sign-in screen in the studio: test customers and test money (agreed 17 Dec) are not built, so a new business cannot yet try the bank itself before approval.
- [ ] Building a bespoke fintech by conversation (Custard AI's venture mode sending the build to Petal, the result shown on Quarter) is not connected: it waits on Custard AI's side.
- [ ] Paid launch on a business's own address (fee plus the domain's own price, badge, 5 free edits, preview account limit): waits on the owner's answers on price and limit, and on the build above.
- [ ] The helper acting by itself (noticing problems, drafting offers, reminders), as the front page shows: not built.
- [ ] Quarter's owner is not emailed when a business asks to go live; it shows in Businesses only.
- [ ] The other dashboard screens (Customers, Connect, Settings, Credit, Earnings) still have the light look.
## Quarter front page: the system that acts (18 Dec, evening)
- [x] The three demos rebuilt on frosted glass with no green (18 Dec, night): the business examples play as say it, it sets up, it runs; the owner section shows one thing at a time with what it saw and what it got ready; the crypto panel is the customer's exchange screen where the coin moves, balances run and the business's fee lands. Tried in a browser at phone and desktop sizes.
- [x] Page retold top to bottom: ten kinds of business each showing what was said, what gets set up, what the helper brings the owner and what the customer sees; a new owner section ("It doesn't wait to be asked."); the customer phone with a card fix and a reminder; cards and crypto worded for the founder; the parts split into what every business has and what it adds; crypto send now shows a receipt. Tried in a browser at phone and desktop sizes.
- [x] Top headline changed to "Your fintech. Run by intelligence." (owner's choice).
- [ ] The page now shows things the product does not do yet: the helper noticing problems, drafting offers, checking prices and reminding customers by itself. Needs building with Custard AI, or the examples toned down before publishing.
## Quarter: the remaining emails (18 Dec, afternoon)
- [x] To the owner: own address is live, cash-out sent, key created or switched off, monthly statement. Tried with a temporary test business against Resend's test inbox: each accepted once, a repeat sent nothing.
- [x] To a business's customers, under the business's name: money in, money out, bill paid, naira card made or loaded, PIN set or changed. Tried with a stand-in for the mail service: one email per payment, nothing while a payment is waiting.
- [x] Settings switch "Email customers when their money moves" (on by default; a changed PIN is always emailed). Saving tried on the server; not clicked in a browser.
- [x] Owner confirmed customer alerts are on by default, with an off switch in Settings.
- [x] The five gaps closed (18 Dec, 14:40): card payment, refund and refusal (naira and dollar cards; refusals at most one per card in 10 minutes); cash-out not sent (to the owner) and a transfer or dollar withdrawal that failed after being accepted (to the customer, always sent); dollars arriving and dollar withdrawals; crypto exchange and crypto bought with naira; identity check confirmed or not accepted. Tried on a temporary test business with a stand-in for the customer mail service and Resend's test inbox for the owner: each sent once, a repeat sent nothing, the off switch held back cards and identity but not a failed payment. 19 rule checks pass.
- [x] Owner confirmed (18 Dec): identity result emails follow the business's customer-email switch.
- [ ] Not seen with a real event: a real card payment or refusal, a real dollar payment, a real swap, a real identity result, a real failed cash-out.
- [ ] Not built: an email for a dollar card being made or loaded, crypto arriving from or sent to an outside wallet, the $0.50 charge a dollar card takes for a refused payment, and "your identity check is being reviewed".
- [ ] After publishing: see one real payment, one real cash-out and the 1st-of-month statement arrive.

## Quarter credit emails and email look (18 Dec)
- [x] One shared look for every Quarter email (sign-in, welcome, product update, credit).
- [x] Receipt when a credit top-up is paid; notice when credits run low (under 10) and when used up, once per dip.
- [x] Samples of six emails sent to the owner.
- [x] Owner confirmed the low-credit level: below 10 credits (about $1 left; a new business starts with 20).
- [ ] See one real top-up produce its receipt after publishing.

## Quarter partner email through Resend (18 Dec)
- [x] Quarter-branded signup, invitation, sign-in link, recovery, email-change and reauthentication templates; partner password-recovery page; welcome and approval email through Resend with the existing sender as a no-lockout fallback.
- [x] Partner product-update opt-in at registration and Settings; owner-only campaign composer with review; private campaign/delivery records; signed one-click unsubscribe; bounce and complaint suppression through the existing Resend webhook.
- [x] Rule checks and browser checks: 56 targeted tests, all eight templates rendered, recovery and persistent unsubscribe on a phone-sized screen, campaign screen as a temporary administrator; no campaign sent and test records/access removed.
- [x] Use `Quarter <hello@usequarter.com>` (the owner's verified root-domain choice, replacing `mail.usequarter.com`). The replacement API key and sender are saved, and Resend accepted a live test to its own test recipient on 18 Dec with a provider reference and no error.
- [ ] Run one real signup confirmation, password recovery and welcome email through Quarter's auth/onboarding paths.
- [ ] The replacement webhook secret is saved; confirm the endpoint points to `https://usequarter.com/api/public/email/resend-webhook` for sent, delivered, bounced and complained events. The live test remained `accepted` with no delivery event recorded yet. Publish, then run one small opted-in campaign delivery check.
## Quarter launch pass: wallet payment, personal payout name, Custard Chief of Staff, dashboard helper (17 Dec, evening)
- [x] Add credit by bank transfer: a live business picks $5–$50 on Overview, gets a temporary Safe Haven account and the exact naira (provider dollar rate, rounded up), and the credit is added once from the bank's own record; the money settles into Quarter's own Safe Haven account. A real temporary account was opened from the test site; the "added only once", second-payment and wrong-amount steps were run in the database on a temporary test business. 6 rule checks pass.
- [ ] Add credit, one real payment — nobody has paid into an account yet: needs publishing and one small transfer, then seeing the credit appear and the money in the main account.
- [ ] Owner's answer still open: what "use Custard AI workspace" meant for the wallet payment (built as: Quarter's own account takes it, Custard AI's business is simply the first to try it).
- [x] Cash-out account in the owner's own name (owner chose the BVN check, 17 Dec): the owner confirms their name once with their BVN and the bank's code; first and last name kept, set once; an account is accepted when it carries the business name or both of the owner's names. Review finding fixed: only the check the owner started can confirm the name. 9 rule checks pass.
- [ ] Owner's BVN check and saving a personal account — not run with a real BVN (needs a real owner, their phone and ₦100 of credit).
- [x] Dashboard helper checked in a phone-sized browser as a temporary test business: mic and "Prefer to chat?" open it, a typed question was answered and led to Settings, and Custard's requests opened Customers and the keys, prepared a cash-out, filled the payout account number, refused a fee that is not the business's, a bank request and a request carrying a PIN.
- [ ] Dashboard helper with Custard AI's own voice and chat — still only seen with Quarter's own helper; Custard does not allow its chat on the test address. Needs publishing.
- [x] Note to Custard AI written (Files: Quarter-to-Custard-AI-Chief-of-Staff-on-Partner-Dashboards.md) asking how each business's Cofounder / Chief of Staff attaches to the dashboard mic. For the owner to send.
- [x] Bank list on the payout form no longer repeats a bank that the bank's own list carries twice.
- [ ] Full audit of the older money paths (transfers, bills, swaps retried after an unclear answer; deposit alerts that a business never received) — known gaps, not fixed in this pass: each needs the owner's go-ahead because it changes how money moves.
## Quarter: new sign-in for a business's bank (17 Dec)
- [x] Sign-in screen rebuilt: the bank's own card in its colour, Continue with Google (Google's coloured logo), one box for email or username, the code as six boxes that submit themselves, fields with the label inside. Bullet list removed. Tried in a browser on a temporary test bank at phone and desktop sizes (welcome, wrong code, right code, details, username rule).
- [x] Username: chosen while opening an account (optional) or later under Account; signs in with a code sent to the account's email. 10 rule checks pass.
- [ ] Google sign-in on a bank — built and its rules tested, but never run against Google itself: needs publishing and one real try on usequarter.com/bank/<name>. Not offered on a business's own web address.
- [ ] Signing in by username end to end, and choosing a username under Account — not tried in a browser (needs a customer with a real account).
- [ ] Carrying the look through the rest of the customer's bank — the fields and code boxes are shared already; home, cards, crypto and dollars screens have not been restyled.

## Quarter: floor prices, business prices, credit, Privacy and Terms (17 Dec)
- [x] Quarter's prices changed to the owner's list: TV and electricity ₦50, naira card ₦500, naira card loads free, money arriving free, cash-out ₦500, dollar withdrawal $1 before the exchange (rate untouched), dollar account $3 taken once from the first payment, BVN/NIN lookup ₦100 in credit, airtime and data no fee with the commission shared 50/50. 626 checks pass.
- [x] "Your prices" in Settings: a business adds its own price (naira/dollar amount, or a percentage where it makes sense) to eight services and keeps all of it; limits held on the server. Tried in a browser as a temporary test business at phone and desktop sizes.
- [x] Business credit: every business has $2 (existing ones too), lookups and document checks are taken from it once each, shown on the overview; the owner can add or take credit with the master key.
- [x] Privacy and Terms pages for HashIT App Limited (doing business as Quarter, Enugu State), linked from the front page footer and sign-in. Opened in a browser at phone and desktop sizes. Drafted by the assistant: needs a lawyer's read.
- [x] Dollar card price: owner answered $3.00; set in the code and the live price list.
- [x] Dollars received: owner answered Maplerad's charge plus 1% (at least $1); built, with the business's own price on top.
- [x] Contact email on Privacy and Terms: owner confirmed hello@usequarter.com (whether the mailbox receives mail is unchecked).
- [x] Fixed exchange fee on crypto swaps: a business picks a percentage or a fixed amount in USDT (up to 5 USDT, the owner can change the limit), taken in what the customer receives; never both. Saving, the limit and switching back tried in a browser as a temporary test business; no real swap run with it.
- [ ] Custard AI support price — the flat $0.15 is switched off; waits on Custard AI's real cost per conversation (question written in Files: Quarter-Question-to-Custard-AI-Support-Cost.md, for the owner to send).
- [ ] Credit below zero is shown as owed but not yet taken from a business's earnings, and a business cannot buy more credit itself — needs the owner's go-ahead on how (take from earnings automatically, or pay in).
- [ ] A business's own dollar earnings (on dollars received and withdrawals) are counted but cannot be cashed out; only naira can.
- [ ] None of the new prices tried with real money: a bill with a business price, a naira card, a dollar load, a first dollar payment, a dollar withdrawal, a real lookup charge. Needs publishing and a pilot customer.
- [ ] Owner to note: dollar card loads cost Quarter more at Maplerad (3% wallet move + $1 or 2% load) than the 1.5% + 3% rate margin charged — a loss on most loads until the price changes.
## Quarter front page: who it's for, small prompt bar (17 Dec)
- [x] The open prompt text is replaced by a turning wheel of eight kinds of product, each with one line and an example moment, plus Pause/Play; the prompt is now a copy button with a small "Read it" link that unfolds the text. Tried in a browser at phone and desktop sizes (turns on its own, pause, pick a name, copy, read, hide).
- [x] Heading "Built for what you're building." — confirmed by the owner 17 Dec.
## Quarter dashboard: mic card on the first screen (17 Dec)
- [x] Dark card at the top of Overview with the mic in the middle, "Tap the mic to start talking" and "Prefer to chat?"; it opens Custard AI's assistant where Custard allows it, and Quarter's own helper elsewhere. The small "Ask Quarter" button is gone from Overview and stays on the other screens; earnings moved to a light card under it. Tried in a browser as a temporary test business at phone and desktop sizes.
- [ ] Mic card opening Custard AI's own voice and chat — only seen with Quarter's own helper; Custard's chat is not allowed on the test address, so it needs publishing.
- [x] Owner's answer: mic card above the earnings (built, confirmed 17 Dec).
## Quarter connected to Custard AI's assistant (17 Dec, from Custard's handover)
- [x] Pages speak Custard's three messages and three surface names; every request gets one answer (completed, failed or cancelled) with confirmed figures only; PINs, codes and identity numbers are refused both ways. 28 rule checks pass.
- [x] Front page (show a part, play the card and crypto examples, open sign-up), dashboard (open a screen; fill in exchange fee, colour, cash-out or payout account for the owner to save) and customer bank (transfer, bills, cards, freeze, crypto price and buy/sell, sign-up) carry the requests out. Tried in a browser as a temporary test business and pretend customer by sending the pages Custard's requests.
- [x] Monex linked to Tari and PayNaija to Daniel, with their Custard business IDs saved.
- [x] Custard's chat loads only on addresses Custard allows; elsewhere the built-in helper stays. "Ask Quarter" and "Talk to us" open it.
- [x] Receiver for Custard's credit notices built (signed, stored once, matched to the business); answers "not set up" until the signing secret is saved.
- [x] Quarter's Custard API key and webhook signing secret saved by the owner; the key lists Monex and PayNaija at Custard, and a notice signed with the secret was accepted, stored once and matched to PayNaija on the test site (test row removed).
- [x] Custard now has our notice address (it held a wrong one before).
- [ ] Run Custard's test notice against the live address — needs the site published.
- [ ] Tari and Daniel showing on the banks — Custard allows them on monex.usequarter.com and paynaija.usequarter.com, but the banks are at usequarter.com/bank/monex and /bank/paynaija; waits on Custard adding usequarter.com for both, or on those two addresses being set up.
- [ ] Custard's chat seen open and talking on an allowed address, and a real request arriving from it — not possible from the test environment (Custard does not allow its address); needs publishing.
- [x] The bank tells the assistant the signed-in customer's naira balance and customer number (owner decided 17 Dec); it is sent again whenever the balance changes.
- [ ] Taking what the reserve covered from a business's earnings — recorded per business, not deducted; needs the dollar-to-naira rate to use.
- [ ] Sending each bank's services, fees and limits to Custard as facts — waits on the key.
- [ ] Planned payments and a scan code — answered "not offered"; planned payments wait on the owner's decision about standing instructions.
- [ ] A typed question in the front page bar reaching Custard's assistant — Custard's chat cannot take one yet; asked for in the reply note.
## Quarter: test mode, going live, lighter dashboard (17 Dec)
- [x] Part 3, dashboard clean-up: four tabs (Overview, Customers, Connect, Settings); Connect leads with a ready prompt for AI coding tools, then the link, other ways to add it, and keys and alerts last; Settings is one short form with one save; old Keys address leads to Connect; one prompt shared with the front page. Tried in a browser as a temporary test business at phone and desktop sizes.
- [ ] Part 1, test mode with pretend customers and money (a new business can create customers, send, pay bills, get cards and swap without a bank or real money) — not built; test mode today is setup and look-around only. Waits on the owner's go-ahead.
- [ ] Part 2, asking to go live from the dashboard (a business sends its details, the owner approves in Businesses) — not built; today the owner approves by hand. Waits on the owner's go-ahead.
## Quarter: compact glass header, calmer sign-in, lower hero (17 Dec)
- [x] Smaller logo and header on every Quarter page, header plates in frosted glass, "+" removed from the ask bar, headline moved down with the film zoomed in, sign-in type calmed down. Seen in a browser at phone and desktop sizes (front page, menu, sign-in, create account).
- [x] Header stays at the top on sign-in, the dashboard and the customer bank. Sign-in seen in a browser; dashboard and bank not opened signed in this time.
- [x] Customer bank on a big screen: owner chose to keep the centred phone column; nothing to change.
## Quarter and Custard AI: requests, truthful answers, proactive brief (17 Dec)
- [x] A guide can ask the front page, the dashboard and the customer bank to show a screen or fill in a form, and hears what really happened (shown, prepared, awaiting approval, completed, cancelled, failed); repeats are never done twice; nothing about who the customer is leaves the page. Tried in a browser as a pretend customer and a signed-in test business, phone and desktop; review findings fixed.
- [x] Dashboard and customer bank opened signed in: header stays at the top, nothing stretches, "Ask Quarter" and "Talk to us" open at the bottom.
- [x] Follow-up note for Custard (Files: Quarter-Custard-AI-Follow-up-Corrections-and-Proactive-Delegation.md): corrections to the first reply, the real request/answer contract, proactive delegation asks, credits.
- [ ] Owner: send the follow-up note to Custard — the first reply contained points that are not true of the product.
- [ ] A real payment reported through this path (awaiting approval to completed) — needs a customer with a real account and Custard's widget on the other end.
- [x] Linking Monex's and PayNaija's existing Custard accounts with no step for them (17 Dec, IDs from Custard's handover). Syncing their details as facts still waits on Quarter's Custard key.
- [ ] A Custard customer record for every person who opens an account, and signed events to Custard (money arrived, payment failed, card paused) — waits on Custard's address, signing method and answers.
- [ ] Credits: Quarter covers a business's helper when its Custard credits run out and deducts it from earnings (owner decided 17 Dec) — waits on Custard's per-business usage figures and low-balance notice.
- [ ] Standing instructions (pay this every month within a limit approved once) — needs the owner's decision, since today every payment needs the PIN.
- [ ] Card requests by conversation (freeze, load) and dashboard changes by conversation — not built; the guide opens the screen only.
## Quarter: one guide everywhere (17 Dec)
- [x] Front page: new bar (text on top, round +, mic and send together), sparser hero; asking moves the bar to the bottom of the screen and brings the right part of the page into view. Tried in a browser at phone and desktop sizes with a real question.
- [x] Dashboard: the same guide as a small button that opens at the bottom and takes a business to the right screen. Rules tested; not yet tried in a browser as a signed-in business.
- [x] Customer bank: "Talk to us" now opens above the tab bar instead of covering the screen. Not yet tried in a browser as a customer.
- [x] Requirements brief for Custard AI written (Files: Quarter-Custard-AI-Handshake.md).
- [ ] Custard AI as the guide's intelligence and voice — waits on the owner's Quarter workspace on Custard, the agent IDs and Custard's answers to the brief. Until then the guide answers with Quarter's own model and the browser's speech-to-text, and does not speak back.
- [ ] Guide carrying out steps inside a dashboard screen or the bank beyond opening the screen and filling a transfer or airtime form — waits on the agreed action list with Custard.
## Quarter: ask bar, crypto, sign-in, dashboard and bank look (17 Dec)
- [x] Hero line became an ask bar: type or speak, Quarter answers and points to the right part of the page; counted per visitor and per day. Asked two real questions in a browser.
- [x] Crypto section: four coloured coins that move and a try-it panel (buy, then send) with example amounts. Tried on phone and desktop sizes.
- [x] Sign-in, business registration and the partner dashboard restyled; opened every dashboard tab as a temporary test business.
- [x] Customer bank restyled (bold type, square corners, floating "Talk to us" with voice); opened every tab as a pretend customer with no bank account.
- [ ] Not tried: speaking into the microphone (the test browser has none), Google sign-in, and the bank with a customer who has a real account, cards and balances.
- [ ] Publishing — the owner's click; none of this is on usequarter.com until then.
## Quarter landing page (17 Dec)
- [x] Replace the temporary front page with the approved dark, bold Quarter design, refined mark and partner wordmarks.
- [x] Add interactive banking showcase, card finishes and a copyable prompt covering Claude, Cursor, Lovable, Bolt and Windsurf.
- [x] Verify desktop, phone, reduced motion, copying and dashboard navigation.
- [ ] Publication and real Monex banking walkthrough require publishing and the owner’s sign-in code; no funds move in this design request.
## Quarter phase one: editable fees and partner cash-out (16 Dec)
- [x] Move every fee, share and margin into an editable fee list (owner can change any of them with the master key); naira card 1,000 with 400 to the partner, dollar card $2.50.
- [x] Partner cash balance (earnings) with cash-out through Safe Haven to the partner's registered bank account only; 250 banking tests pass; wallet and fee pages answered on the preview with Custard's key.
- [ ] Register each partner's payout bank account and run one real cash-out — requires the partner's bank details from the owner and publishing; no real payout sent yet.
- [x] Credits side of the wallet: $2 starting credit and charges built 17 Dec (see top); taking a negative balance from earnings is still open.
- [x] Phase 2: hosted sessions and Didit identity checks (16 Dec) — built and tested against a stand-in provider.
- [x] Customer levels 0–3 (16 Dec): level worked out from evidence, editable unlocks and limits, level-targeted hosted sessions, per-partner blocking switch (off for everyone); 309 banking tests pass; ladder read on the preview with Custard's key.
- [ ] Turn level blocking on for a partner — waits on the owner's say-so and on confirming the starting limits against Safe Haven's own account tiers.
- [ ] Phase 2 go-live — waits on the owner's Didit API key, webhook secret and two workflow IDs (level 2: ID + selfie + sanctions; level 3: proof of address), then one real check.
- [x] Charging partners for identity checks — taken from the business's credit since 17 Dec.
- [x] Phase 3, view layer (16 Dec): hosted wallet page (balance, account, activity, cards, level upgrade), partner colour, partner's own Custard agent, framing limited to the partner's listed websites; 327 banking tests pass; page opened in a browser for a test customer.
- [x] Standalone bank (16 Dec, "go ahead and build"): a business's own bank at a short name or its own address, emailed-code sign-in, 4-digit PIN, send money and airtime through the same rails, advice and refusal explanations, optional assistant that fills forms but never sends and never sees account/phone numbers; crypto flat fee removed, business keeps its own exchange fee; level amounts from Kuda/Moniepoint/OPay; 389 banking tests pass; tried in a browser as a customer without a bank account and as a new business in the dashboard.
- [ ] Standalone bank, real money — untested: the code email arriving, a transfer and an airtime purchase for a customer with a bank account, a swap with an exchange fee, a business's own address end to end (needs an approved business and its DNS record). Needs publishing and a pilot customer.
- [x] Standalone bank, round two (16 Dec): customers open an account on the bank (email code, BVN/NIN, bank's code, first PIN); data, TV and electricity; card, crypto and dollar screens; code emails under the business's name with replies to it; iOS-style app with tabs, sheets and motion; dashboard switches for sign-up and sender. Tried in a browser at phone size: sign-up to the BVN form, first PIN, bill sheets with live networks and electricity companies, all five tabs.
- [ ] Standalone bank, round two, untested with real providers: a real BVN/NIN check and bank code opening an account, any bill payment, getting/loading/freezing a card and showing its details (naira card details use the card maker's own viewer), turning on crypto and a swap, a dollar account application and moving dollars to naira, and a code email arriving with the business's name. Needs publishing, an approved business with a short name, and a consenting pilot customer.
- [x] Crypto orders, pay first then settle (16 Dec): buy USDT/BTC/ETH from the naira balance (price fixed when paid, waits as Processing when the platform is short of coins, completed by the every-minute background pass, never refunded or failed by code), send crypto to another wallet (address checked per network, PIN), owner view of waiting orders and one email when orders wait over 15 minutes. 415+ banking tests pass; Buy and Send screens tried in a browser up to the approval step.
- [ ] Crypto orders, untested with real providers: a real purchase (bank debit, coins handed over), a real send, the automatic top-up that buys missing coins with naira already in the crypto account, and the owner email. The crypto price source could not be reached from the test environment. Needs publishing and a consenting pilot customer.
- [ ] Crypto orders, owner's part: naira collected sits in the main bank account; moving it into the crypto account to restock coins is done by hand (no automatic bank-to-crypto-account funding built). Unconfirmed bank payments and unanswered hand-overs wait for the owner to settle through the owner routes; no dashboard screen for that yet.
- [ ] "Pending, not refund" for the rest of the system (cards and bills still return money when the provider definitely refuses) — waits on the owner confirming which features to change.
- [ ] Standalone bank, still not built: selling crypto back into the naira bank balance, cash-out of exchange fees earned in currencies other than naira, a business truly sending from its own email address (owner chose name + replies instead).
- [ ] Phase 3, Custard agent knowing the customer and reading their account — waits on an agreed handshake with Custard AI; the widget has not been loaded with a real agent ID.
- [x] Phase 4, partner dashboard (16 Dec): sign-in, earnings and cash-out, payout account with name match, customers and hosted links, page settings, keys, owner tools; tried in a browser as a new test business; 346 banking tests pass.
- [x] Phase 4, sign-up (16 Dec, "sign up and start testing"): a business registers itself in test mode (look-around routes only, no bank or money), the owner approves it and sets its share.
- [ ] Phase 4, pretend customers and money in test mode — not built: test mode today is setup and read-only calls; needs the owner's go-ahead (a simulated bank is a sizeable piece).
- [x] Linking and entry points (17 Dec): add a business by email (links itself on first sign-in), owner-only Businesses screen opening any dashboard, "Add to your app" with copy-ready code, Quarter front page on usequarter.com (also at /quarter); Monex bank at /bank/monex, PayNaija added in test mode at /bank/paynaija; Didit sandbox keys saved and answering. Tried in a browser as an owner and as an invited person.
- [ ] usequarter.com — attached to the project "ramp-glide-connect"; the owner must disconnect it there, connect it here and unset api.custardai.dev as primary, otherwise it redirects. The front page on that address is untested until then.
- [x] Monex owner invited by email (17 Dec); the dashboard links itself on their first sign-in — not yet signed in.
- [x] PayNaija owner invited by email (17 Dec); links itself on their first sign-in — not yet signed in.
- [ ] PayNaija needs approving with its fee share (owner's decision); Custard AI's owner email not given yet.
- [ ] Phase 4, link Monex's and Custard AI's owners, register PayNaija, then run the pilot — waits on the owners' sign-in emails and each business's colour, Custard agent ID and websites; cash-out, payout-account lookup and the customers list with real customers are untested in a browser.
- [ ] Phase 4, partner's own web address for hosted pages (CNAME), the separate addresses under usequarter.com (needs `QUARTER_DASHBOARD_ORIGIN`/`QUARTER_EMBED_ORIGIN` and the domain pointed at this app) and the usequarter.com pages — not started.
## Card purchase history and spend alerts (15 Dec)
- [x] Add `GET /cards/:id/transactions` and Sudo card alerts (purchase, refund, decline, one-time code, status) with safe fields only; 142 Rails tests pass.
- [ ] Switch on live alerts — requires the owner to save `SUDO_WEBHOOK_TOKEN`, add the address and token in the Sudo dashboard, and publish; no real card purchase observed yet.
## Custard transaction webhook details (13 Dec)
- [x] Add correlation fields and safe failure reasons to existing signed settlement notifications; 130 Rails tests pass, including handler/signature regressions; preview build OK.
- [x] Document actual delivery limits: Sudo asynchronous settlement is not implemented; relay/provider clearance and live acceptance remain unverified.
- [ ] Publish and run live partner acceptance — requires publication, provider/relay clearance, and consenting test identities/payments; no live funds moved.
- [ ] Address separate pre-existing onboarding persistence/provisioning and transaction notification retry gaps — outside this payload-only request; owner approval required before widening scope.
## Custard banking collections (13 Dec)
- [x] Add partner-owned temporary checkout accounts, verified receipts, atomic ledger confirmation and durable signed notifications.
- [x] Exercise collection isolation, retries and payment rules; prepare the copy-ready banking integration guide.
- [x] Verify live collection tables, row-security, service-only confirmation grants, active two-minute watchdog and real authenticated collection lookup; initial schema visibility delay resolved.
- [ ] Complete live collection acceptance — requires publication, Custard Rails partner credentials/receiver and a consenting test payment.
## Dev54 native launch handoff (2 Dec)
- [x] Compile verified partner guide, optional website prompts, a browser-safe helper and a sendable cover letter; distinguish implemented features from deployment/device acceptance and correct automatic-auth/splash claims.
- [x] Test the delivered helper (8 passing checks) and inspect the seven-file archive before sharing; no API or native runtime changes in this documentation task.
## Dev54 store provisioning — Step 3 (2 Dec)
- [x] Add authenticated preview/apply/status subscription setup for Apple and Google; customer credentials remain in Dev54's vault, jobs store only approved settings and safe results, and per-app execution leases are fenced against stale retries.
- [x] Verify 140 mobile/store regressions plus 31 delivery-kit tests, exact prices, safe retry/read-back, confirmation and partner/account isolation; real local Dev54 requests returned 400/404 and unauthenticated requests 401; real table permissions checked and integration guide written.
- [ ] Complete live Apple/Google provisioning acceptance — requires customer store credentials, existing app records, explicit customer approval and API publication; no live store subscriptions/prices created yet. RevenueCat catalog mapping remains separate from this store-provisioning step.
## Dev54 purchase testing — Step 2 (2 Dec)
- [x] Add explicit RevenueCat Test Store purchases through the existing SDK, restricted to watermarked Android debug previews; signed/TestFlight release paths reject test keys.
- [x] Verify 120 targeted regressions, signed-source delivery and actual installer execution; Dev54's real local connection returned 200 and all three authenticated release guards returned 400 without scheduling. Document setup and rebuild the versioned bundle.
- [ ] Validate the native Test Store sheet on a fresh Android preview — requires API/runner deployment, a RevenueCat Test Store key/products and an Android device; no real test purchase or native sheet verified yet.
## Dev54 native purchases — Step 1 (2 Dec)
- [x] Add real RevenueCat purchases, restore, customer identity and entitlement-update APIs to the existing bridge and shared runner; public per-platform configuration only.
- [x] Verify configuration, purchase/error/restore/account flows and source delivery: 119 targeted tests passed, including actual installer store-key selection; versioned bundle rebuilt and integration documented.
- [ ] Validate real Apple/Google sandbox purchases — requires publication/deployed runner, customer RevenueCat/store products and store test accounts/devices.
## Monex Safe Haven identity parity (1 Dec)
- [x] Add partner-scoped OTP validation, four identity initiation types and NIN-compatible customer provisioning; preserve banking-first and legacy BVN input.
- [x] Verify official provider contracts and 52 regression checks, including mocked NIN initiation/validation/account flows; document schemas and live-testing limits.
- [ ] Publish and complete real BVN/NIN/VNIN/USSD consent/account acceptance — requires publication and consenting team identities/OTPs; no real identity checks or bank accounts created in this update.
## Dev54 modern mobile enhancements (1 Dec)
- [x] Implement external browser/auth handoff, native back/swipe navigation, offline recovery and file exports in the existing wrapper runtime.
- [x] Add push permission/token/tap APIs, native store review and lifecycle events without duplicate SDKs.
- [x] Run 104 bridge/source-generation/API regressions and real Android compilation; exercise browser exports and notification flow with explicitly simulated native transport; document setup/deployment/device limits.
- [ ] Compile and validate new Android/iOS features on devices — requires deployed runner recipe, app-specific push/store configuration and devices.
## Dev54 native runtime parity (1 Dec)
- [x] Add origin-restricted document-start bridge, native safe-area updates, status-bar theming and matching launch styling; existing native delegates retained.
- [x] Configure iOS associated domains and expose allow-listed Android certificate metadata, distinguishing installed APK certificates from Play upload keys.
- [x] Run native-generation, bridge and API regressions; exercise real local credential validation and signed-source delivery, plus browser bridge behavior with explicitly simulated native transport. Versioned agent bundle rebuilt.
- [ ] Publish API/deploy runner recipe, compile fresh Android/iOS artifacts and validate on physical devices — current runner reads the previously deployed recipe; publication, store access and devices required. No new compiled/native-device parity claimed.
## Dev54 silent mobile failure (1 Dec)
- [x] Correct partner wrapper runner selection and verify repository access: configured runner lists main and has successful prior builds; source/callback base uses the canonical API origin.
- [x] Return safe, structured failure reasons and failed-step information to Dev54; preserve key-scoped access; 65 targeted mobile/API/key tests pass, including no charge for a pre-start terminal failure and malformed-provider responses.
- [x] Verify the new Android preview through completion — original CreatorOS failure read back as repository_unavailable using Dev54's own key; corrected preview reached succeeded through the updated API; Android download returned HTTP 200, 7,372,209 bytes and APK archive signature. No new device install claimed.
- [ ] Publish the API changes for production availability — requires publishing; production still serves the previous API code.
## Monex Rails partner delivery (30 Nov)
- [x] Unify Safe Haven OAuth/banking and Quidax relay with HTTPS Nginx deployment pack; 7 relay socket tests and 26 provider/economics/security tests pass. Activation waits on VPS installation, DNS/TLS, provider allow-lists and Petal relay secrets/publication; no live money verified.
- [x] Register Monex with the agreed 80% partner / 20% platform share, preserving the existing fee defaults.
- [x] Register securely saved partner credentials; local fees/transactions return 200, unregistered credential returns 401; 11 targeted tests pass. Publish the opaque-key compatibility update before live access.
- [x] Deliver exact endpoint guide, correcting unsupported withdrawal fees and gross-versus-net split claims; fresh Safe Haven OAuth 403 and Quidax IP refusal prevent provider readiness.
- [ ] Resolve fresh provider refusals and complete financial acceptance — Safe Haven OAuth access and Quidax fixed-IP relay/provider acceptance are required; no customer onboarding or money movement verified.
- [ ] Activate Monex callbacks — requires Monex's actual webhook receiver URL.
## Dev54 standalone delivery kit (30 Nov)
- [x] Complete iOS native permissions/bridge, camera, push and AppsFlyer integrations, provider authorization/sending and store-evidence clients; 31 passing tests, combined-SDK browser proxy flow and parsed publishing workflows. Deliver inspected v2 source ZIP.
- [ ] Verify new signed Android/iOS integrations on devices — requires Dev54 runner/store access and devices; Custard AI's existing TestFlight delivery is already working per the user.
- [x] Package configurable Android native shell, Android preview/store and baseline iOS TestFlight recipes, isolated storage schema, encrypted vault helpers, runner client, and installation/acceptance guide. iOS microphone/automatic biometric injection and optional SDKs explicitly refuse unsupported configuration; no production-parity claim.
- [x] Run 12 passing configuration, permission, vault, runner and generated-shell checks; validate three workflow definitions and schema grants; inspect all 16 archive entries for secrets and excluded files.
- [ ] Activate and validate inside Dev54 — requires access to the separate Dev54 project, its runner connection, customer store credentials and physical devices.
## Monex Android startup correction (29 Nov)
- [x] Preserve the previous icon and microphone safeguards; correct the initial native navigation notification. Three isolated native-UA welcome-to-sign-in browser checks and three regression tests passed.
- [x] Produce and inspect replacement APK `6b0c5718ae6be334d3d1c8b0`; verify packaged correction, icon, audio controls, and public download; provide download link and QR. Real-phone calls remain a device test, not verified here.
## Broad scope and structural model scheduling (24 Nov)
- [x] Make archetype pages/entities/workflows advisory; derive required pages from the request and product surface, never a keyword family; reconcile resumed plans without template expansion.
- [x] Automatically schedule proven routine secondary pages on Flash inside the existing conversation; preserve Argon ownership of complex work and final review, with no-proof/failed-work fallback.
- [x] Add 18 cross-domain and forced-scheduling regressions; full suite 2,221/2,221; rebuild `2026-11-24-request-scope-auto-secondary`; document limits in docs/ops/request-scope-auto-secondary-2026-11-24.md.
- [ ] Deploy this version and run a matched complex build/layout-edit benchmark — requires the new deployed version and production validation.
## Complex live validation (24 Nov)
- [x] Confirm deployed secondary-work version and exact committed bundle hash; 38 targeted tests pass.
- [ ] Run an isolated complex hospitality app, apply a site-wide layout edit, inspect delivered workflows on phone/desktop, and report recorded costs and repair handling against historical evidence.
## Excluded requirements and first-build model routing (24 Nov)
- [x] Correct exclusion-list extraction without dropping positively requested features; add regression tests.
- [x] Keep frontier reasoning for foundations and complex work; add frontier-specified informational/read-only page handoffs to the fast model, requiring current validated dependencies; return to frontier review after one step, with unchanged verification and model-specific accounting.
- [x] Run routing/integration tests, version and rebuild the agent bundle, and document deployment plus matched-cost validation requirements.
- [ ] Measure live before/after cost and quality for equivalent first builds — preceding `2026-11-24-secondary-work-exclusions` package is live; complex initial cost $6.97 versus historical $5.62 (24% higher), edit $0.94, no optional handoff occurred. New automatic scheduling needs deployment and matched production validation; no savings claimed.
## Root-cause generation reliability (24 Nov)
- [x] Replace regex scope guesses with the existing compiler authority; retain genuine undefined-name failures, including JavaScript, and batch checks over the proposed tree.
- [x] Let evidence-led repair scope include the shared files implicated by a defect, preserving user/plan protections and design ownership.
- [x] Preserve defect identity across automatic repair turn ids, and stop double-counting worker-claimed attempts; unchanged failed repairs stop, changed defects may continue.
- [x] Add regression tests (19 new cases; 2,184 tests passing), rebuild/version the agent bundle, and prepare the downloadable Custard pricing-alignment letter; preview compilation is clean.
- [ ] Complete matched repair/cost validation — deployed version and hash confirmed; isolated initial website + text edit both delivered and browser-checked (2/2 recorded verification passes versus historical 6/10). Targeted tests 22/22. Actual stylesheet repair and unchanged-defect stopping not exercised live; exact historical request/source fixture missing for attributable cost reduction. Report: docs/ops/proof-led-repairs-validation-2026-11-24.md. Separate excluded-feature extraction defect observed; no behaviour changed.
## Atelier Lace v5 completion (21 Nov)
- [x] Confirm latest builder version, claim atelier-lace-v5 address, and publish current ready revision.
- [x] Inspect logo and imagery on all four phone/desktop pages; no overflow or page errors. Verify entrance motion, mobile menu navigation, reduced-motion visibility, and on-screen booking confirmation. Submission is in-memory only: no appointment is saved or sent to the salon.
- [ ] Named-address HTTPS activation — atelier-lace-v5 claim is active and revision 2 published, but its certificate still fails; direct deployment address serves correctly. Waiting on host certificate activation.
## Atelier Lace final polish (21 Nov)
- [x] Refine visitor-facing wording in the canonical agency guide; existing design tests pass and agent core rebuilt.
- [x] Publish the two salon price-label edits; verified phone/desktop rendering, service-to-booking navigation and actual entrance motion. Booking submission not exercised; no live appointment created.
- [x] Prepare a sendable Custard AI letter explaining the brief and verification expectations.
- [x] Activate the new natural-voice guidance for future builds — builder now reports the newer 2026-11-21-consistent-craft-logos version.

## Custard reply (8 Nov): billing/pause follow-ups
- [x] og-image.png serves a real 1200×630 PNG on every site, refreshed per published build (router redeploy)
- [x] iconUrl on partner site-info; no builder logo as default icon (lettermark from site name)
- [x] Bare sites.custardai.dev: answer CNAME target + what it shows (redirect to custardai.dev)
- [x] Backend status webhooks: grace started/ended, paused, resumed
- [x] Active days per site over a date range on GET /projects/:id/backend
- [x] Credits used per build: top-level creditsUsed on turn.completed + GET /turns/:id
- [x] Partner pause and billing pause tracked separately; pauseReasons shows both
- [x] Answer auto top-up question (not offered yet)
## Custard reply 2 (8 Nov evening)
- [x] Issue certificate for bare sites.custardai.dev (switched to automatic validation; https forwards to custardai.dev)
- [x] Accept iconUrl on custardai.dev; copy the logo into Petal storage
- [x] Confirm reported active days match daily charges (same ledger rows)
- [ ] Automatic top-up below 100 credits — needs owner go-ahead (Custard has no saved card; only a credit grant so far)
- [x] 8.54-credit refund — owner decided: no refund
- [x] Grant Custard 10,000 credits (balance now 10,450.96)
- [ ] Email owner (ikemadu26@gmail.com) when Custard drops below 1,000 credits — hourly check built, emails switched on; delivery blocked until buildwithpetal.com is reconnected as the email sender (owner action)

## Current frontend request
- [ ] Replace rejected small robot crew with a bold steel-and-amber workshop, substantial figures and task-specific articulation; verify actual motion and terminal stops.
- [x] Replace cartoon crew with articulated 3D robots; initial-thinking integration, phase/terminal tests, phone light/dark captures, motion/stop/reduced-motion verification completed.
- [ ] Observe the robots during an actual signed-in build — browser verification timed out opening the authenticated builder; no paid build started.
- [x] Refine the existing iOS chat and fix oval action buttons without changing generation, billing, or Cloud.
- [x] Check chat appearance and controls on phone and desktop (public/loading state; authenticated conversation not available).

- [x] Stage 1–2: ExecutionState + execution loop replaces batch page writer and router harvest (deleted `writePlannedPages`, `pagesReferencedByRouter`, `[...planned, ...fromRouter]`)
- [x] Stage 3: missing shared modules resolved inside the loop (re-run on newly written files); write-gate and late passes deleted
- [x] Stage 4: inspector AI call + module deleted; critic model review deleted (deterministic rules kept)
- [x] Stage 5: product-usefulness check merged into prd-acceptance (one acceptance authority); backend table check and feature flags stay — different jobs, not duplicates
- [x] Stage 6: reviewed — context already has one entry point (context/index); design-intel (what the project is) and design-knowledge (craft rules) are intentionally separate inputs, no merge
- [x] Stage 7: build-server syntax fixer is report-only (never rewrites verified source); callback shim and chunk-recovery rewrite already gone
- [ ] Stage 8: live benchmarks (small edit, 4-page site, medium app, hospital) — blocked on user publishing

## Webby-style engine (approved)
- [x] Stage A: tool-calling loop (read/list/search/create/edit/plan/finish), per-write validation, periodic typecheck, state-based finish, circuit breaker, tests
- [x] Stage B (first builds; edits still on patch path): wire first builds + edits to the loop; delete planFirstBuild shell scheduling, rawPageCompletion, runChunkedGeneration, swallowed catch
- [x] Readiness consolidation: finish + commit read one readiness verdict; stable-foundation model from the import graph; old step engine (agent-loop.ts) deleted
- [ ] Edits: move existing-app edits onto the tool loop (still on patch path)
- [ ] Stage C: compaction at 70%, per-call tracing (TTFT, tokens, tool/validation time) into turn_events/turn_economics
- [ ] Stage D: live benchmarks A-D, then hospital (E) only after A-D pass

## Design quality (Webby comparison)
- [x] apply.ts installs fonts into index.html for Vite SPAs (was __root.tsx-only → design system never applied to any generated app)
- [x] Substrate (house style, Geist + Newsreader, 6 accents) and Obsidian (dark editorial, Instrument Serif + Plus Jakarta Sans, 3 accents) packages installed
- [x] tokens.css ships Tailwind v4 `@theme inline` so bg-background/text-muted-foreground/font-serif actually resolve in generated apps
- [x] resolvePackageForIntent: deterministic package + accent from the brief (no AI call)
- [x] first-build brief carries DESIGN.md + COMPOSITION_RULES (section shapes, anti-monotony, rhythm) + COPY_RULES (banned AI vocabulary)
- [x] systemTextOf: every system message (incl. cache_control part arrays) reaches runToolLoop — first builds ran on "[object Object]" so no manual, skills or design contract was in live context
- [x] managedSurfaceRefusal in tool-loop: config stems (vite/tailwind/postcss/.postcssrc, any extension), package.json/tsconfig/components.json/index.html, and a second stylesheet are refused deterministically
- [x] write validation covers .css (v3 @tailwind directive, unbalanced braces), not just tsx/jsx
- [ ] Live bakery re-run vs 2m08s / 11 calls / $0.0098 / 15 files baseline — blocked on user publishing

## Billing MVP (approved 2026-09-27; spec = .lovable/plan.md)
- [x] 1 Cost capture: every AI call ACTUAL or ESTIMATED cost basis
- [x] 2 One pricer + one billing-eligibility authority
- [x] 3 SIMPLE complexity class
- [x] 4 Configurable economics (revenue/credit, margin, min charge, rounding)
- [x] 5 Reservation / release (DB)
- [x] 6 Reservation feeds runaway-cost ceiling
- [x] 7 Actual-cost settlement, no build debt, idempotent
- [x] 8 Customer credit meter (estimate / using / used)
- [x] 9 Minimal admin economics
- [x] 10 Billing regression tests, suite, typecheck, build
- [ ] 11 Live bakery benchmark billing report — needs user publish

- [x] Economic ceiling tied to reservation
- [x] Billing DB warnings fixed (5 functions server-only)
- [ ] Publish billing build + live bakery reconciliation (waiting on publish)
- [x] Pause mobile / API-backend / Chrome-extension pipelines for launch (flags off, hidden from site, never reach the engine)
- [x] Effort pricing engine (price from work, cost for margin; admin breakdown; tests)
- [ ] Six-build live benchmark suite on effort pricing — waiting on publish
- [ ] Commercial decision + Kimble Cloud Readiness Report — after the benchmark suite

## Closing the gaps (approved 2026-10-05)
- [x] P1.1 One connector model + catalog mapped over existing integrations
- [x] P1.4 Connector Hub screen grouped by category with status
- [x] P1.2 One-click sign-in flow built (signed state, encrypted tokens, popup connect)
- [ ] P1.2b Switch on Stripe Connect, Google, GitHub — blocked: needs user developer-app credentials
- [ ] P1.2c Create the saved-connections table — blocked: database unreachable right now, retry next turn
- [ ] P1.3/5/6 First one-click connectors, in-chat connect card, health monitor — after P1.2
- [ ] Phase 2 Speed, Phase 3 Coverage, Phase 4 Launch Kit

## Custard AI developer platform (parent brand)
- [x] Phase 1: developer API keys (sk_custard_), per-key project scoping
- [x] Phase 2: embeddable preview links + OpenAPI description
- [x] Phase 3: hosted MCP server (/api/public/v1/mcp, 7 tools) + @custardai/mcp stdio bridge + partner memo and developer guide
- [ ] Publish @custardai/mcp to npm — needs Custard's npm organisation
- [ ] Switch package/docs default to api.custardai.dev — needs that address connected
- [ ] Check hosted MCP from outside — needs Petal published

## Design variety pipeline (approved 13 Nov)
- [x] Four new looks (Kinetic, Monolith, Brutalist, Bloom) as design-system packages
- [x] Look rotation per project within the brief's family (same brief, different projects → different looks); explicit style words lock the look
- [x] Six layout archetypes chosen per project and rendered into the design direction; manual's fixed Hero→Features→Testimonials→Pricing→FAQ order neutralised
- [x] Custard API + MCP: optional `style: { layout, look }` on first build
- [x] Tests, full suite, agent-core rebuild + version bump

## Custard: honest edit failures (16 Nov)
- [x] Section-expansion fallback only for a plain "add sections" ask; Mama Kay request never creates MoreSections
- [x] Unfinishable edits end failed / no_safe_edit, no revision, no charge
- [x] Content edits send only the files holding the content and patch in place
- [x] wa.me / tel / mailto / own domains are not reference sites
- [ ] Re-run Mama Kay's request live — needs Petal published and build server updated (owner action)

## Custard: hero freedom (16 Nov)
- [x] Blocks optional, bespoke heroes allowed
- [x] Removed SaaS hero formula from landing guidance
- [x] Hero label optional; never address/hours
- [ ] Live check on a new restaurant/salon site after the build server updates

## Hashit to Rails deposit forwarding (4 Dec)
- [x] Verify Rails accepts Hashit-forwarded Safe Haven account-credit events, ignores unrelated accounts, deduplicates retries, and signs Monex delivery; 76 Rails regressions pass.
- [x] Supply stack-neutral, Node, Python and Laravel forwarding guidance in `Hashit-SafeHaven-Rails-Forwarding.md`.
- [ ] Deploy the forwarder on Hashit's server — blocked on server-side access/deployment; Safe Haven's destination must remain unchanged.
- [ ] Add Monex push/email alerts separately — its current receiver verifies and records Rails events only; changes must be made in the Monex project.

## Rails: USD agent cards via Maplerad (15 Dec)
- [x] Company USD cards on the shared card routes (issue, load, withdraw, freeze, close, history, full details with access log)
- [x] Loads charged in naira to the customer's bank account at the owner-set USD rate; $3 per card + 1.5% per load (min $0.50), all platform
- [x] Signed Maplerad alerts (card ready/failed, purchases, declines, refunds, charges) forwarded to partners
- [x] Relay support for Maplerad, tests (171 Rails tests), partner guide `Custard-AI-USD-Cards-Integration.md`
- [x] Live Maplerad exchange rate with 3% added on loads and 3% taken off withdrawals (all platform); owner-set rate is the fallback
- [ ] Owner: update the Contabo relay, approve its address at Maplerad, set a fallback USD rate, publish; then confirm the live rate with one real quote
- [ ] First live card — blocked on the owner steps above; closing a card (`/terminate`) and company-card alerts are unverified until then
- [ ] Automatic retry of naira refunds/payouts recorded as "owed" and of movements marked `reconcile` — not built; they are handled by hand from the ledger until the owner asks for it

## USD agent cards: spend-only policy (15 Dec)
- [x] Refuse USD cash withdrawals, remove advertised reverse rates, preserve load/merchant refunds and funded-card safety.
- [x] Run 178 banking regressions, confirm build OK, rebuild the versioned agent bundle, and prepare the revised Custard guide.
- [x] Independent code review completed with no confirmed findings; lint produced no result. Partner guide was checked locally but was outside the review snapshot.
- [ ] Activate for partners — requires publication; Custard must remove withdrawal controls in its own app.

## Custard AI corporate customer on the Hashit main account (15 Dec)
- [x] Pooled company customer `30226fe8-6990-40c7-9985-add15056b612`: collections settle into the main account; USD cards are paid from collected money only (ledger balance, no bank transfer)
- [x] Safeguards: payouts, bills, statements, naira cards and crypto refused for this customer; unrelated main-account deposits never booked to Custard; 193 banking tests; checked on the preview with Custard's key
- [ ] Owner: ask Safe Haven to approve the Contabo address `167.86.100.243` — every Safe Haven call (Monex banking, collections) is refused with "IP not allowed" since the relay moved
- [ ] Owner: publish — until then the live service answers `customer_has_no_bank_account` for this customer
- [ ] First real collection and first card on this customer — blocked on the two owner steps above

## USD cards: freeze when empty + USD accounts (15 Dec)
- [x] Empty USD cards freeze automatically (on card alerts and reads); a load releases the card first, then loads it, and freezes it again if the load is refused; a partner's own freeze is untouched
- [x] USD accounts via Maplerad: apply (hosted identity check), approval alerts, receiving details, verified dollar payments credited to a ledger balance, 1% receiving fee (min $1, owner confirmed), all platform
- [x] Convert dollars to naira: paid from the platform Safe Haven account into the customer's own account at the live rate less 3%
- [x] 2,561 tests pass; partner guide `Rails-USD-Accounts-And-Card-Freeze-Guide.md`
- [x] Independent review: four findings fixed (partner freeze never relabelled, unclear card release checked before loading, provider ids kept off ledger rows, payouts only at a live rate); lint produced no result
- [ ] Owner: fund Maplerad — Spend Wallet was −$66.01 and Treasury $0.55 on 15 Dec, so no card can be loaded
- [ ] Owner: ask Maplerad (a) what it charges on USD account payments, (b) whether a purchase attempt on a frozen card still costs the $0.50 decline fee, (c) that USD accounts are switched on for the business
- [ ] Owner: publish; then first live application and first real dollar payment — the payment alert shape (`collection.successful` + verify) is from the docs and unproven live
- [ ] Not built: retry for an application whose registration timed out at Maplerad (a repeat may be refused as "already exists"); automatic follow-up of naira payouts the bank did not confirm; sending dollars to a US bank account

## Quarter landing page refinements (17 Dec)
- [x] KeshPay first and quieter partner names; moving cards with the Qtr mark pressed into the metal; busy iOS-style phone with the floating voice helper (ask, approve, done); help as a core feature
- [ ] Owner: publish to show it on usequarter.com

## Quarter dashboard: owner's five fixes (17 Dec)
- [x] Connect: prompt and link on top, a link to Settings under the link, one closed list of optional extras (keys, alerts and allowed websites inside it, each explained)
- [x] Logo upload in Settings, shown with no background on the bank's welcome screen and signed-in header
- [ ] Owner: publish to show it on usequarter.com


## Quarter dashboard: notes stack and wallet card (17 Dec)
- [x] Weekly notes as a foldable stack: titles only, tap to open, one step each, dismiss one by one (remembered on the device, returns when the numbers change)
- [x] Balance as a dark wallet card: large amount, three small tiles, payout account and Cash out / Add account on the card
- [ ] Owner: publish to show it on usequarter.com

## Quarter: credits, owner name fallbacks, assistant charges, own address status (17 Dec, evening)
- [x] Credit shown as credits everywhere (10 per $1); buying shows credits with the dollar price; narrow "identity checks on your customers" wording removed
- [x] Assistant use charged to credit: Custard AI's covered cost + 50% after 5 free a month, once per notice
- [x] Owner's own name for cash-outs: BVN code, then ID and selfie, then Quarter by hand; unfinished ID check shown on return
- [x] Own web address: live status with "Check now" on Connect (the address field and its record already existed)
- [ ] vNIN as a third way — blocked on a verifier ID from Safe Haven
- [ ] Confirm with Custard AI what one "reserve covered" notice stands for — owner to ask; until then "5 free" counts notices
- [ ] First real ID-and-selfie check by an owner, and first real covered notice from Custard AI — need publishing and real use
- [ ] Own web address reaching the bank end to end with a real domain — untested

## Quarter: customer view, earnings, assistant reports, own email (17 Dec, night)
- [x] Customers: "View" opens one customer (balance, account number, phone, cards, recent activity); the private link is a quiet row below
- [x] Earnings screen: by period and service, every payment, statement download; statement and balance now follow one rule
- [x] Assistant can be asked for earnings, payments, a customer or credit (read-only); it hears everything on the customer's card (owner's answer)
- [x] A business can connect its own Resend account in Settings (test email to the owner before saving; Quarter's sender is the fallback)
- [ ] Custard AI must add the `partner_report` request to Quarter's assistant — owner to send `Quarter-to-Custard-AI-Reports-and-Email.md`
- [ ] First real customer balance and cards on a live business, and first real Resend connection — need publishing and a real account
- [x] Quarter's own welcome email on sign-up and "you are live" email on approval (sent as Quarter from Petal's sending address; no email was actually delivered in a check)
- [ ] Admin (all-businesses) statement still sums by the old rule — not changed

## Quarter: assistant voice, folding mic card, cancel, loading figures (17 Dec, late)
- [x] Assistant never loaded on usequarter.com: Quarter's own "may it show here" check answered no on the live site, so the mic fell back to the typed helper. The check is now forgiving (Custard AI's answer decides; Quarter's own addresses when it cannot be asked)
- [x] Mic card folds to one row and remembers it on the device
- [x] Cancelling a bank-transfer payment is saved; money that still arrives is credited
- [x] Earnings, credit and customer balance show a placeholder, never zero, while loading
- [ ] Owner: publish, then tap the mic on usequarter.com — the assistant's sheet should open with its own mic; voice end to end is untested from here (Custard AI's chat refuses to open inside the test preview)
- [ ] Why the live check answered no is not confirmed (the live server's request to Custard AI is the likely cause); after publishing the server log line "custard chat page not read/reached" names it
- [ ] Custard AI side: the assistant speaking first on the dashboard (its saved openings are payment_failed, card_empty, upgrade_available — bank ones) and the `partner_report` request

## Quarter: Custard AI's reply on reports and email (17 Dec, night)
- [x] Custard AI has switched `partner_report` on for Quarter's assistant and each business's cofounder
- [x] New on Quarter's side: email report (one customer or a period), named months, earnings by service, one customer's payments
- [x] App emails switched on (owner's answer): nine sign-in codes this week had been held back
- [x] Owner: a customer's details may stay in Custard AI's saved conversation
- [ ] Owner: send `Quarter-to-Custard-AI-Reports-Reply.md` to Custard AI so they save `email`, `month` and `breakdown`
- [ ] Not tried in a browser or from the mic: the four new requests; and no sign-in code has been seen arriving since emails were switched on

## Quarter: fintech studio (18 Dec)
- [x] Landing story pass: launch speed, founder delegation and included customer support; identity first, full modular stack, broad audience, editable ideas, polished bank preview and shorter page. Checked editable ideas, preview pause/play and both paths at phone and desktop sizes; six existing rule checks pass. AML wording is limited to verification screening, not transaction monitoring.
- [x] Front page wording changed top to bottom: say what you want to build, Quarter builds it; structure unchanged
- [ ] Owner: the page now promises building by conversation, which is not built yet — publish when ready for that
- [ ] Ask Custard AI for one broad overview of what the end-to-end studio needs (venture mode for Quarter, finance only, sending builds to Petal, showing results on Quarter)
- [ ] Not built: building by conversation from the dashboard mic, the trial address with the "Powered by Quarter" badge and account limit, 5 included edits, paid go-live with domain, dashboard tailored per business, switch to turn the customer assistant off
- [ ] Owner to settle: go-live price $29.99 or $39.99; trial limit 10 or 20 accounts
- [x] Front page (18 Dec, second pass): one bar at the top that takes the typed idea to sign up and keeps it for the dashboard; no mic or assistant on the public page; "launch free" as the quiet second option; the two stacked boxes joined into one moving section; local wording, no dashes
- [ ] Not checked signed in: the kept idea showing on the dashboard's talk card ("You told us", "Carry on from here"); it opens Quarter's typed helper with the words ready, and Custard AI's assistant does not receive them yet
- [ ] Local wording note for the assistant (how Nigerian fintech is really talked about) goes with the brief to Custard AI
- [x] Front page (18 Dec, evening): "Your business. Our whole stack." removed; "Built for what you're building" moved up under the top with a ticking setup panel for each kind of business; the copy the prompt part stays near the bottom. Checked on phone and desktop sizes.

## Quarter: each business's own co-founder (18 Dec, night)
- [x] A linked business (Monex, PayNaija today) opens its own co-founder beside the dashboard; he stays open across screens; the mic and "Ask" button open him. Tried with PayNaija: he was asked to open Customers and the dashboard did it.
- [x] Root cause found and fixed: Quarter's pages refused to draw any Custard AI screen inside them (a rule kept for the engine's pages). This also blocked the assistant's chat on the dashboard and the banks.
- [x] The co-founder can suggest switching Cards, Crypto, Dollars or the Customer helper; the owner says yes or no in the studio. Tried from the page itself (yes, no, already on).
- [x] The studio shows how many conversations the customer helper had (counts only).
- [x] Saving or removing a bank's own address tells Custard AI, so the helper may appear there.
- [x] Finished conversations and cases from Custard AI are kept once each; a conversation is matched to its business.
- [ ] Owner: send `Quarter-to-Custard-AI-Studio-Reply.md`; publish so the fix reaches usequarter.com.
- [ ] Waits on Custard AI: a way to link a NEW business (today only Monex and PayNaija have a co-founder); saving the `studio_part` suggestion on each co-founder; how to pass typed words and the first brief into his screen; which business a case belongs to; the voice connection's rules; building a bespoke fintech by conversation.
- [ ] Not tried: his microphone inside the panel; the address message to Custard AI with a real own address; the wide-screen layout with him open.

## Quarter: phone package, store pictures and "live on the web first" (22 Dec)
- [x] Store guide opens with where the product already works on the web (live / awaiting approval / paused), with copy and open; the studio shows web and stores as two separate tracks
- [x] Android: a real test app was made and downloaded through the guide (22 Dec, 7.4 MB). Test app and signed Play Store package can be started from the guide; one at a time, a few a day; Play package only after launch payment; the app's signing key is made once and kept sealed
- [x] Store pictures (app icon 1024, Play icon 512, Play banner 1024×500) drawn from the logo and colour and saved from the browser
- [x] iPhone package: built with the founder's own Apple key once they connect their account (see the section below); not tried with a real account
- [x] Screenshots: Quarter makes five or six from the app's own screens
- [x] Each Play package carries the next version number
- [ ] Not seen in a browser: the studio's two-track notice (needs a ready built product); a signed Play package end to end (needs a paid business)
- [ ] Owner: publish so the live site has all of this

## Quarter: store accounts connected to Quarter (22 Dec, later)
- [x] A founder connects their own Google Play or Apple account once in the store guide (step 1); the key is checked with the store, kept sealed, never shown again. Tried on screen with made-up keys: Google and Apple each refused them and nothing was kept
- [x] Google Play: "Send to Google Play" puts the signed package in the founder's Play Console as a draft internal test with their app name and description; "Send all to Google Play" puts the screenshots on their store page
- [x] iPhone: "App Store package" is signed with the founder's own Apple key and sent to their TestFlight by a new builder recipe
- [ ] Not tried with a real account: a real Google key, a real package send, a real picture send, a real Apple key, a real iPhone package (needs a paid business, and Codemagic billing switched on for Mac builds)
- [ ] Not built: Apple's store page words and screenshots sent from Quarter; pressing "submit for review" from Quarter (the founder does both in their store account)
- [x] Owner switched on billing for the Custard team in Codemagic; the Custard Go build ran and the public TestFlight link is saved (22 Dec).

## Quarter: PayNaija go-live (22 Dec)
- [x] PayNaija switched live on Quarter: every product open (dollar accounts included), levels enforced for all customers, Quarter's customer alert emails off, share 80% (same as Monex) until the owner answers the share question
- [x] Go-live letter with the full route list and the build brief for PayNaija's own Lovable project (Files: Quarter-PayNaija-Go-Live-22-Dec-2026.md)
- [ ] PayNaija: create its live key, save its alert address, and repoint its app to Quarter (its app still calls the providers directly; it can only be changed from its own project)
- [ ] PayNaija: say whether existing customers hold money or accounts in its current setup, before any are moved
- [ ] Not built: a business swapping in its own bank and crypto keys from its dashboard (agreed for PayNaija for later)

## Quarter: studio by stage, $199.99 own domain name, helper on by default (22 Dec, 11:00)
- [x] $39.99 removed: a ready-made bank's own domain name costs $199.99 in credit (owner confirmed), in the page, the server and the database's own charge check
- [x] Price is shown only on tap: the studio no longer shows any price; "Use your own domain name" on Set up → Connect shows it and takes it once; a built product's price shows after "Launch"
- [x] A live business sees only an Assistant card on Home (ask box, co-founder, open your bank); a business in test mode keeps the studio (idea, try your bank, ask to go live)
- [x] Customer switches (cards, crypto, dollars, customer helper) moved to Set up → Brand, "What customers get"
- [x] Customer helper on by default for new businesses and switched on for PayNaija, Custard AI and the two test businesses
- [x] "Address" reworded to "domain name" in the dashboard, its messages and the "domain name is live" email
- [x] Tried on phone and computer as a temporary live business (removed): Home, the switches, paying $199.99 from test credit once, the domain form; then in test mode
- [ ] Not seen: the "Launch" price step for a built product (no built product exists yet); a real domain name being added after paying

## Quarter: go-live application, owner review and invoice (22 Dec, 12:30)
- [x] "Go live" in the studio opens a seven-question form, one at a time, saved as it goes; nothing is paid; sent applications are promised a review within 48 hours
- [x] Owner reviews under Businesses → Applications: approve with a share, ask for more, or decline; the business is emailed each time
- [x] Ready-made bank: live at once and free on approval. Built product: numbered invoice (PDF attached to the email), stays in test mode until paid, then live at the agreed share
- [x] The email's button opens the payment itself; credit pays in one tap, otherwise the bank account for exactly what is missing opens by itself and the invoice is paid when the money arrives
- [x] Tried as two temporary businesses (removed) on a phone-sized screen and a computer: the form, ask for more and resend, both approvals, the invoice email accepted with its attachment, the invoice download, the bank account opening, paying from pretend credit and going live
- [ ] Not tried: a real bank transfer paying an invoice; an invoice above $500 (a single transfer that large); how the emails look in a real inbox
- [ ] Not built: a PDF invoice for the $199.99 own domain name (still paid under Set up → Connect); a BVN check inside the application
- [ ] Owner: publish so the live site has all of this

## Quarter landing: money into the wallet, shorter crypto (22 Dec, 14:16)
- [x] Naira removed from the wallet currencies
- [x] Wallet shows paper notes dropping into the wallet instead of cards
- [x] Crypto: the "You keep" figure and the three part list removed, story folded into the heading line

## Quarter landing: headline, three ways switcher, earnings showcase (27 Dec, 11:30)
- [x] Headline back to "Build or embed financial products."
- [x] Three ways shown as one switcher (Launch, Build, Embed) instead of numbered columns
- [x] Earnings rebuilt: nine services, 100 to 1,000,000 payments, turning digits, compact on a phone; figures tied to the price rules by test
- [ ] Owner: confirm what the provider gives back on data purchases (the example uses airtime's 3% until a data purchase records one)
- [ ] Owner: publish so the live site has all of this

## Quarter: Toluwase's website and company documents (27 Dec, 12:29)
- [x] Found why his website stopped: Quarter's building account was never topped up (the top-up was refused), and the background restart called an address that refuses it
- [x] Building account topped up; both faults fixed in code
- [x] Company documents in the go-live application: certificate, status report and memorandum required; proof of address and licence optional; individuals asked for nothing
- [x] A company already in review is asked for its documents from its dashboard; approval is refused until they are in
- [x] Published and restarted his website build (writing started 12:44 UTC)
- [x] Build finished, website online, ready email delivered to him (12:52 UTC)
- [ ] Not tried on screen: the upload step and the review list (both need a signed-in owner)

## Quarter: custom app builder and price corrections (30 Dec, 20:03)
- [x] Price removed from the "ready" email
- [x] Akawo.ng corrected from $999.99 to $199.99; ordinary websites stay on the first step; corrections never raise a price
- [ ] Owner: confirm the higher price steps (question asked)
- [ ] Custom app builder for every product type (thrift, marketplaces, dues, creator apps...): plan with the owner, then build in stages
- [ ] Owner: publish so the live site has all of this
- [x] Go-live price now rises with the work: $199.99 start, $3 per unit beyond 40, capped at $2,999.99; Akawo.ng set to $249.99
- [x] Built websites keep to five pages unless the founder names more

## Quarter: remittance, the remaining parts (31 Dec, 00:08)
- [x] Send abroad in a remittance app: dollars to arrive, wallet and network, naira cost shown, one PIN approval, sent on by itself
- [x] The business's Abroad tab under Customers: coming in, going out, totals and what it earned
- [x] Sender is sent back to the link's page after paying; both sides can share a receipt; the payment partner is no longer named
- [x] Tried in the practice app on a phone-sized screen (send abroad end to end)
- [ ] Not tried: a real send abroad, a real payment from abroad, the way back from the payment page, the Abroad tab with real rows (needs a signed-in owner of a live remittance business)
- [ ] Owner: a small real-money test in both directions, once a remittance business is live
- [ ] Owner: publish so the live site has all of this

## Quarter: stuck build, footer and the ready card (31 Dec, 11:05)
- [x] Found why Queens Savers stopped: its product picture is drawn in code, which the website check cannot see, and both corrections were never told how the check measures
- [x] Builder now told to mark a drawn product picture; corrections carry how each finding is measured; corrections counted per website, not per business
- [x] Built websites: nothing after the copyright line, told to the builder and checked on every build
- [x] Ready card: Go live sits right under "View your product", the assistant below it, Services off that card
- [x] Queens Savers corrected with the new note, passed the check and delivered (01:44 UTC)
- [x] Akawo.ng: the sentence after its copyright line is gone from the live website
- [x] Go live in one or two steps with the domain name inside it: built 1 Jan 2027 (see below)
- [ ] Owner: publish so the live site has all of this

## Quarter: go live in two steps with the domain name (1 Jan 2027)
- [x] Application in two steps: your business, then your domain name (have one, need one, decide later)
- [x] A name the business already has connects by itself once it is live
- [x] A name bought through Quarter: search and price, own invoice, registered once after payment, connected with nothing to add (built and tested against the database rules; never run against the real seller)
- [x] Home card: what is happening with the domain name, then the live website and app links
- [x] Email when it is live: website link, app link, what to do next
- [ ] Blocked: the domain seller refuses the live site (needs a fixed, allow-listed address). Until then "I need one" stays hidden. Needs the seller's calls sent through the relay, the relay updated on its server, and 138.68.133.213 allow-listed in the reseller panel
- [ ] Yearly renewal of a bought name by invoice (owner: the business pays): decided, not built
- [ ] Not checked on screen: the two steps, the Home card (they need a signed-in owner)
- [ ] Owner: publish so the live site has all of this

## Quarter: standard price, custom app quote and the held build (1 Jan 2027, 15:40)
- [x] Found why Queens Savers was held: a safety fixer rewrote the app's "join a group" request name, and the wording check read unused starter files
- [x] Both fixed in code
- [x] Standard launch price: $199.99 plus each added service, $699.99 with all; priced again by the database when the invoice opens
- [x] Launch and Build pay it to go live; a business adding Quarter to its own product still goes live on $20 of credit
- [x] A live business adds a service by invoice; only what was paid for stays on at launch
- [x] Custom app: quoted $299.99 to $2,999.99, its own invoice, built only once paid; new builds are the website with the standard app
- [x] Akawo.ng set to $199.99; Toluwase, Josh pay and korney start with extras off (owner's answer)
- [ ] Put Queens Savers through again once this is live
- [ ] Not checked on screen: the price box, adding a service and the custom app offer (they need a signed-in owner)
- [ ] Owner: publish so the live site has all of this

## Quarter: starter level, two upgrade paths and the verified wallet (1 Jan 2027, 20:43)
- [x] Phase 1: every BVN, NIN and ID document number kept sealed for Quarter alone; confirmed or not; tied to the customer; owner finds a number or opens a customer's records, each look written down
- [x] Limits screen beside Prices: each level's three limits and the verified wallet's four
- [ ] Phase 2: level 0 becomes bills only; the verified wallet (ID checked, no bank account) with its limits in force
- [ ] Phase 3: crypto bought from the wallet balance
- [ ] Phase 4: float naira card on the wallet, address typed when the card is asked for
- [ ] Phase 5: the seamless upgrade screens (BVN, then NIN, then ID check) and matching support wording
- [ ] Not kept: the pictures of an ID check (they stay with the check provider), and numbers from checks made before today
- [ ] Not checked on screen with a signed-in owner: Limits saving, identity records
- [ ] Owner: publish so the live site has all of this
