import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Party, QUARTER_SIGNER, Signature, agreementBody, partyGaps, signerOf, type AgreementParty } from "@/lib/quarter-agreement";
import { agreementPdf } from "../rails/agreement-pdf";
import { partyFromAnswers } from "../rails/agreement.server";

const company: AgreementParty = { kind: "company", legal_name: "Acme Technologies Limited", reg_number: "RC 1234567", address: "12 Allen Avenue, Ikeja, Lagos State, Nigeria", signer_name: "Ada Okafor", signer_title: "Director" };
const person: AgreementParty = { kind: "individual", legal_name: "Chidi Emmanuel Nwosu", address: "4 Park Lane, GRA, Enugu, Nigeria" };
const mark = { kind: "drawn" as const, strokes: [Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 100 + i * 10 : 150 + (i % 4) * 20))] };

/** The agreement's own rules: who may be the other side, what counts as a signature, and what the words say. */
describe("the service agreement", () => {
  it("is signed for Quarter by Dr. Ike Madu", () => {
    expect(QUARTER_SIGNER.name).toBe("Dr. Ike Madu");
  });

  it("takes a registered company or a person with no company, and words each one differently", () => {
    expect(Party.safeParse(company).success).toBe(true);
    expect(Party.safeParse(person).success).toBe(true);
    const co = JSON.stringify(agreementBody(company)), me = JSON.stringify(agreementBody(person));
    expect(co).toContain("a company registered in Nigeria under number RC 1234567");
    expect(co).toContain("allowed to sign for Acme Technologies Limited");
    expect(me).toContain("a person signing for themselves and not for a company");
    expect(me).toContain("personally responsible");
    expect(me).not.toContain("RC ");
    expect(signerOf(company)).toEqual({ name: "Ada Okafor", title: "Director, Acme Technologies Limited" });
    expect(signerOf(person).name).toBe("Chidi Emmanuel Nwosu");
  });

  it("needs a company's CAC number and signer, and never asks an individual for them", () => {
    const { reg_number: _n, ...noNumber } = company;
    expect(Party.safeParse(noNumber).success).toBe(false);
    expect(partyGaps({ ...company, reg_number: "none" })).toMatch(/CAC number/);
    expect(partyGaps({ ...company, signer_name: "" })).toMatch(/person signing/);
    expect(partyGaps({})).toMatch(/company or for yourself/);
    expect(partyGaps(person)).toBeNull();
  });

  it("is written plainly: Quarter's address, no dashes, no provider names, no web addresses", () => {
    for (const party of [company, person]) {
      const words = JSON.stringify(agreementBody(party));
      expect(words).toContain("56 Chime Avenue, New Haven, Enugu State, Nigeria");
      expect(words).toContain("96%");
      expect(words).toContain("30 days' notice");
      expect(words).not.toMatch(/[\u2013\u2014]/);
      expect(words).not.toMatch(/safe ?haven|quidax|maplerad|sudo|stripe|didit|resend|custard|https?:|api\./i);
    }
  });

  it("accepts a drawn mark or a typed name as a signature, and refuses a dot or a mark outside the box", () => {
    expect(Signature.safeParse(mark).success).toBe(true);
    expect(Signature.safeParse({ kind: "typed" }).success).toBe(true);
    expect(Signature.safeParse({ kind: "drawn", strokes: [[10, 10, 10, 10]] }).success).toBe(false);
    expect(Signature.safeParse({ kind: "drawn", strokes: [Array.from({ length: 40 }, () => 900)] }).success).toBe(false);
    expect(Signature.safeParse({ kind: "drawn", strokes: [] }).success).toBe(false);
  });

  it("starts the agreement from what the application said, as a company or as an individual", () => {
    expect(partyFromAnswers({ party: "company", legal_name: "Acme Ltd", reg_number: "RC 1234567", address_line: "12 Allen Avenue", city: "Ikeja", state: "Lagos", director_name: "Ada Okafor" }))
      .toEqual({ kind: "company", legal_name: "Acme Ltd", reg_number: "RC 1234567", address: "12 Allen Avenue, Ikeja, Lagos, Nigeria", signer_name: "Ada Okafor", signer_title: "Director" });
    expect(partyFromAnswers({ party: "individual", legal_name: "Chidi Nwosu", address_line: "4 Park Lane", city: "Enugu", state: "Enugu" }))
      .toEqual({ kind: "individual", legal_name: "Chidi Nwosu", address: "4 Park Lane, Enugu, Enugu, Nigeria" });
  });

  it("prints as a PDF with both names, the number and the signing record, readable by any reader", () => {
    const bytes = agreementPdf({ number: "QSA-2026-01001", signedOn: "22 December 2026", body: agreementBody(company), quarter: QUARTER_SIGNER, you: { ...signerOf(company), signature: mark }, record: [["Signed by", "ada@acme.example"]] });
    const text = new TextDecoder().decode(bytes);
    expect(text.startsWith("%PDF-1.4")).toBe(true);
    for (const piece of ["Dr. Ike Madu", "Ada Okafor", "QSA-2026-01001", "ada@acme.example", "Acme Technologies Limited"]) expect(text).toContain(piece);
    // Every object sits exactly where the table at the end says it does.
    const table = text.slice(text.lastIndexOf("\nxref\n")).split("\n").filter((l) => /^\d{10} 00000 n/.test(l));
    table.forEach((line, i) => expect(text.slice(Number(line.slice(0, 10))).startsWith(`${i + 1} 0 obj`)).toBe(true));
    expect(table.length).toBeGreaterThan(8);
  });

  it("prints Quarter's side with the owner's drawn signature once one is saved, and the typed name until then", () => {
    const doc = { number: "QSA-2026-01001", signedOn: "22 December 2026", body: agreementBody(person), you: { ...signerOf(person), signature: { kind: "typed" as const } }, record: [] };
    const lines = (bytes: Uint8Array) => (new TextDecoder().decode(bytes).match(/ [ml]\b/g) ?? []).length;
    const typed = lines(agreementPdf({ ...doc, quarter: QUARTER_SIGNER })), drawn = lines(agreementPdf({ ...doc, quarter: { ...QUARTER_SIGNER, signature: mark } }));
    expect(drawn - typed).toBe(20);
  });
});

/** The real database rules: approval only opens the agreement, and signing does the next step exactly once. */
describe("signing, in PostgreSQL", () => {
  let db: PGlite;
  const partner = "00000000-0000-0000-0000-000000000001", project = "00000000-0000-0000-0000-000000000002";
  const owner = "00000000-0000-0000-0000-00000000000a", quarter = "00000000-0000-0000-0000-00000000000b";
  beforeAll(async () => {
    db = new PGlite();
    await db.exec(`create role anon; create role authenticated; create role service_role;
      create table rails_partners(id uuid primary key, name text not null default 'Acme', status text not null default 'testing', revenue_share_pct numeric default 0, assistant_enabled boolean not null default false, launch_paid_at timestamptz, go_live_requested_at timestamptz, updated_at timestamptz default now());
      create table rails_partner_credits(partner_id uuid, amount_usd numeric, kind text, ref text, details jsonb, unique(partner_id,ref));
      create table turn_economics(project_id uuid, credits_charged numeric, credits_refunded numeric);
      create table quarter_applications(id uuid primary key default gen_random_uuid(), partner_id uuid unique, status text, share numeric, answers jsonb not null default '{}', note text, submitted_at timestamptz, decided_at timestamptz, decided_by uuid, updated_at timestamptz);
      create table quarter_owner_actions(id uuid primary key default gen_random_uuid(), actor_user_id uuid not null, action text not null, partner_id uuid, customer_id uuid, detail jsonb not null default '{}', created_at timestamptz default now());
      create sequence quarter_invoice_seq start 1001;
      create table quarter_invoices(id uuid primary key default gen_random_uuid(), partner_id uuid not null, number text not null unique, ref text not null unique, description text not null, amount_usd numeric not null, status text not null default 'open', billed_to jsonb not null default '{}', issued_at timestamptz not null default now(), paid_at timestamptz);
      create table rails_credit_topups(id uuid primary key default gen_random_uuid(), partner_id uuid not null, amount_usd numeric not null, amount_ngn numeric not null, rate numeric not null default 1500, status text not null default 'pending', session_id text unique, paid_amount numeric, paid_at timestamptz, review_reason text, invoice_id uuid, updated_at timestamptz default now());`);
    for (const file of ["0069_quarter_products.sql", "0070_quarter_product_launch_safety.sql", "0077_quarter_domain_price_and_helper_default.sql", "0079_quarter_invoices_one_payment_path.sql"]) await db.exec(readFileSync(`drizzle/migrations/${file}`, "utf8"));
    await db.exec("alter table quarter_products add column trial_started_at timestamptz, add column trial_warning_at timestamptz, add column trial_expired_notice_at timestamptz, add column trial_notice_after timestamptz not null default now();");
    await db.exec(readFileSync("drizzle/migrations/0080_quarter_agreements_signed_on_screen.sql", "utf8"));
    await db.exec(readFileSync("drizzle/migrations/0082_quarter_owner_signature.sql", "utf8"));
    await db.exec(readFileSync("drizzle/migrations/0102_first_credits_before_live.sql", "utf8"));
  }, 60000);
  afterAll(async () => { await db?.close(); });
  beforeEach(async () => {
    await db.exec("delete from quarter_owner_signature; delete from quarter_agreements; delete from rails_credit_topups; delete from quarter_invoices; delete from quarter_applications; delete from quarter_products; delete from quarter_owner_actions; delete from rails_partners;");
    await db.query("insert into rails_partners(id) values($1)", [partner]);
  });
  type Out = { status: string; invoice_id?: string; number?: string };
  const apply = async (status = "submitted") => { await db.query("insert into quarter_applications(partner_id,status,answers,submitted_at) values($1,$2,$3,now())", [partner, status, JSON.stringify({ party: "company", legal_name: "Acme Technologies Limited" })]); };
  const decide = async (decision = "approved", share: number | null = 75) => (await db.query<{ v: Out }>("select quarter_decide_application($1,$2,$3,$4,$5) as v", [quarter, partner, decision, share, decision === "approved" ? null : "Send your CAC certificate"])).rows[0]?.v as Out;
  const sign = async (party: AgreementParty = company) => (await db.query<{ v: Out }>("select quarter_sign_agreement($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as v",
    [partner, owner, "2026.1", JSON.stringify(party), JSON.stringify(mark), JSON.stringify(agreementBody(party)), "abc123", JSON.stringify(QUARTER_SIGNER), "ada@acme.example", "102.0.0.1", "Safari"])).rows[0]?.v as Out;
  const business = async () => (await db.query<{ status: string; share: string }>("select status, revenue_share_pct::text as share from rails_partners")).rows[0];
  const count = async (table: string) => (await db.query<{ n: number }>(`select count(*)::int as n from ${table}`)).rows[0]?.n;
  const product = async () => { await db.query("insert into quarter_products(partner_id,project_id,brief,state,url,price_usd) values($1,$2,'a product','ready','https://product.example','499.99')", [partner, project]); };

  it("keeps one signature for Quarter, replaced by a newer one, and refuses anything that is not drawn", async () => {
    const save = async (sig: unknown) => (await db.query<{ v: Out }>("select quarter_save_owner_signature($1,$2) as v", [quarter, JSON.stringify(sig)])).rows[0]?.v as Out;
    expect((await save({ kind: "typed" })).status).toBe("invalid");
    expect((await save({ kind: "drawn", strokes: [] })).status).toBe("invalid");
    expect((await save(mark)).status).toBe("saved");
    const newer = { kind: "drawn" as const, strokes: [[10, 10, 500, 200, 900, 40], ...mark.strokes] };
    expect((await save(newer)).status).toBe("saved");
    const rows = (await db.query<{ signature: unknown; saved_by: string }>("select signature, saved_by from quarter_owner_signature")).rows;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ signature: newer, saved_by: quarter });
    expect((await db.query<{ n: number }>("select count(*)::int as n from quarter_owner_actions where action = 'signature'")).rows[0]?.n).toBe(2);
  });

  it("a signed agreement keeps Quarter's signature as it was that day, whatever is saved later", async () => {
    await db.query("insert into rails_partners(id,status) values($1,'active') on conflict (id) do update set status = 'active'", [partner]);
    const stamped = { ...QUARTER_SIGNER, signature: mark };
    const out = (await db.query<{ v: Out }>("select quarter_sign_agreement($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) as v",
      [partner, owner, "2026.2", JSON.stringify(company), JSON.stringify(mark), JSON.stringify(agreementBody(company)), "abc123", JSON.stringify(stamped), "ada@acme.example", "102.0.0.1", "Safari"])).rows[0]?.v as Out;
    expect(out.status).toBe("signed");
    await db.query("select quarter_save_owner_signature($1,$2)", [quarter, JSON.stringify({ kind: "drawn", strokes: [[1, 1, 2, 2, 3, 3]] })]);
    expect((await db.query<{ q: unknown }>("select quarter_signer as q from quarter_agreements")).rows[0]?.q).toEqual(stamped);
  });

  it("approval alone switches nothing live and invoices nothing: it only opens the agreement", async () => {
    await apply();
    expect((await decide()).status).toBe("approved");
    expect(await business()).toMatchObject({ status: "testing" });
    expect(await count("quarter_invoices")).toBe(0);
    expect(await count("quarter_agreements")).toBe(0);
  });

  it("refuses a signature before Quarter has approved the business", async () => {
    expect((await sign()).status).toBe("not_approved");
    await apply();
    expect((await sign()).status).toBe("not_approved");
    await decide("changes", null);
    expect((await sign()).status).toBe("not_approved");
    expect(await count("quarter_agreements")).toBe(0);
  });

  it("invoices the first $20 of credit on signing, and goes live at the agreed share only when it is paid, once", async () => {
    await apply(); await decide("approved", 75);
    const done = await sign();
    expect(done.status).toBe("invoiced");
    expect(done.number).toMatch(/^QSA-\d{4}-\d{5}$/);
    expect(await business()).toMatchObject({ status: "testing" });
    const inv = (await db.query<{ amount_usd: string; kind: string; ref: string }>("select amount_usd::text, kind, ref from quarter_invoices where id=$1", [done.invoice_id])).rows[0];
    expect(inv).toMatchObject({ amount_usd: "20", kind: "credit", ref: `golive:${partner}` });
    const pay = async (session: string) => { const id = (await db.query<{ id: string }>("insert into rails_credit_topups(partner_id,amount_usd,amount_ngn,invoice_id) values($1,20,30000,$2) returning id", [partner, done.invoice_id])).rows[0]?.id; return (await db.query<{ status: string }>("select status from confirm_rails_credit_topup($1,$2,30000,now())", [id, session])).rows[0]?.status; };
    expect(await pay("g1")).toBe("paid");
    expect(await business()).toMatchObject({ status: "active", share: "75" });
    expect((await db.query<{ live: boolean; status: string }>("select went_live as live, status from quarter_invoices where id=$1", [done.invoice_id])).rows[0]).toEqual({ live: true, status: "paid" });
    expect((await db.query<{ total: string }>("select coalesce(sum(amount_usd),0)::text as total from rails_partner_credits where partner_id=$1 and kind='topup'", [partner])).rows[0]?.total).toBe("20");
    // A second transfer for the same invoice is held, never credited again.
    expect(await pay("g2")).toBe("review");
    expect((await db.query<{ total: string }>("select coalesce(sum(amount_usd),0)::text as total from rails_partner_credits where partner_id=$1 and kind='topup'", [partner])).rows[0]?.total).toBe("20");
  });

  it("does not take a business live on a credit payment when it has not signed", async () => {
    await apply(); await decide("approved", 75);
    const inv = (await db.query<{ id: string }>("insert into quarter_invoices(partner_id,kind,number,ref,description,amount_usd) values($1,'credit','QTR-X',$2,'Quarter credits',20) returning id", [partner, `golive:${partner}`])).rows[0]?.id;
    const id = (await db.query<{ id: string }>("insert into rails_credit_topups(partner_id,amount_usd,amount_ngn,invoice_id) values($1,20,30000,$2) returning id", [partner, inv])).rows[0]?.id;
    await db.query("select status from confirm_rails_credit_topup($1,'g3',30000,now())", [id]);
    expect(await business()).toMatchObject({ status: "testing" });
  });

  it("gives a built product its invoice on signing, and it goes live only when that is paid", async () => {
    await product(); await apply(); await decide("approved", 80);
    const done = await sign();
    expect(done.status).toBe("invoiced");
    expect(await business()).toMatchObject({ status: "testing" });
    const inv = (await db.query<{ amount_usd: string; kind: string; name: string }>("select amount_usd::text, kind, billed_to->>'name' as name from quarter_invoices where id=$1", [done.invoice_id])).rows[0];
    expect(inv).toMatchObject({ amount_usd: "499.99", kind: "launch", name: "Acme Technologies Limited" });
    const topup = (await db.query<{ id: string }>("insert into rails_credit_topups(partner_id,amount_usd,amount_ngn,invoice_id) values($1,499.99,750000,$2) returning id", [partner, done.invoice_id])).rows[0]?.id;
    await db.query("select status from confirm_rails_credit_topup($1,'s1',750000,now())", [topup]);
    expect(await business()).toMatchObject({ status: "active", share: "80" });
  });

  it("signs once: a second signature changes nothing and gives back the first", async () => {
    await apply(); await decide();
    const first = await sign(), again = await sign(person);
    expect(again).toMatchObject({ status: "already", number: first.number });
    expect(await count("quarter_agreements")).toBe(1);
    expect((await db.query<{ kind: string }>("select party->>'kind' as kind from quarter_agreements")).rows[0]?.kind).toBe("company");
  });

  it("lets a business that is already live sign, as a company or an individual, without changing it", async () => {
    await db.exec("update rails_partners set status = 'active', revenue_share_pct = 80");
    expect((await sign(person)).status).toBe("signed");
    expect(await business()).toMatchObject({ status: "active", share: "80" });
    const kept = (await db.query<{ kind: string; email: string; ip: string; hash: string; who: string }>("select party->>'kind' as kind, signer_email as email, ip, body_hash as hash, quarter_signer->>'name' as who from quarter_agreements")).rows[0];
    expect(kept).toEqual({ kind: "individual", email: "ada@acme.example", ip: "102.0.0.1", hash: "abc123", who: "Dr. Ike Madu" });
  });

  it("refuses a business that is switched off", async () => {
    await db.exec("update rails_partners set status = 'suspended'");
    expect((await sign()).status).toBe("off");
  });
});
