import { describe, expect, it } from "vitest";
import {
  sameIdentityName,
  SessionInput, checkOf, customerKyc, decisionResult, diditSessionPayload, documentDetails, documentKey, freshTimestamp, hostedState, identityEvent, isDecision,
  mayApply, outcome, providerStatus, publicVerification, safeReturnUrl,
} from "../rails/verification";

const ada = { first_name: "Ada", last_name: "Okafor" };
const approved = (over: Record<string, unknown> = {}) => ({
  session_id: "s1", status: "Approved", vendor_data: "v1",
  id_verifications: [{ status: "Approved", first_name: "ADA", last_name: "OKAFOR", full_name: "Ada Chidinma Okafor", date_of_birth: "1994-03-02", nationality: "NGA", document_type: "Passport", document_number: "A0 1234567", issuing_state: "NGA", expiration_date: "2031-01-01", portrait_image: "https://media/x.jpg", address: "ignored when a proof of address exists" }],
  liveness_checks: [{ status: "Approved", score: 0.98 }], face_matches: [{ status: "Approved" }],
  aml_screenings: [{ status: "Approved", total_hits: 0, hits: [{ name: "x" }] }],
  poa_verifications: [{ status: "Approved", formatted_address: "12 Allen Avenue, Ikeja, Lagos" }],
  ...over,
});

describe("identity check outcome", () => {
  it("verifies only on an explicit approval; anything unknown stays pending", () => {
    expect(providerStatus("Approved")).toBe("verified");
    expect(providerStatus("APPROVED")).toBe("verified");
    expect(providerStatus("IN_REVIEW")).toBe("in_review");
    expect(providerStatus("In Review")).toBe("in_review");
    expect(providerStatus("Declined")).toBe("declined");
    for (const s of ["Abandoned", "Expired", "Kyc Expired"]) expect(providerStatus(s)).toBe("expired");
    for (const s of ["Not Started", "In Progress", "Awaiting User", "Resubmitted", "", null, "approved-ish", "Verified"]) expect(providerStatus(s)).toBe("pending");
  });
  it("is billable once it reaches a decision, not before", () => {
    for (const s of ["Approved", "Declined", "In Review"]) expect(isDecision(s)).toBe(true);
    for (const s of ["Not Started", "In Progress", "Abandoned", "Expired"]) expect(isDecision(s)).toBe(false);
  });
  it("approves a customer whose document carries their own name", () => {
    const o = outcome(ada, approved());
    expect(o).toMatchObject({ status: "verified", reason: null, name_match: true });
  });
  it("holds an approved check in another name for review instead of verifying", () => {
    expect(outcome({ first_name: "Bola", last_name: "Adeyemi" }, approved())).toMatchObject({ status: "in_review", reason: "name_mismatch", name_match: false });
    expect(outcome(ada, approved({ id_verifications: [{ status: "Approved" }] }))).toMatchObject({ status: "in_review", reason: "name_unreadable", name_match: null });
  });
  it("keeps only the allow-listed summary: no ID number, picture or screening detail", () => {
    const r = decisionResult(approved());
    expect(r).toEqual({
      first_name: "ADA", last_name: "OKAFOR", full_name: "Ada Chidinma Okafor", date_of_birth: "1994-03-02", nationality: "NGA",
      document: { type: "Passport", issuing_country: "NGA", expires_on: "2031-01-01" }, address: "12 Allen Avenue, Ikeja, Lagos",
      checks: { document: "passed", liveness: "passed", face_match: "passed", sanctions: "passed", address: "passed", records: "not_run" },
    });
    expect(JSON.stringify(r)).not.toMatch(/1234567|media|hits/);
    expect(documentKey(approved())).toBe("NGA:A01234567");
    expect(documentKey({})).toBeNull();
  });
  it("reads the ID number and picture links apart from the kept summary, https links only", () => {
    const d = documentDetails(approved({ liveness_checks: [{ status: "Approved", reference_image: "https://media/selfie.jpg" }], id_verifications: [{ ...approved().id_verifications[0], front_image: "https://media/front.jpg", back_image: "http://media/back.jpg" }] }));
    expect(d).toEqual({ number: "A01234567", personal_number: null, images: { front: "https://media/front.jpg", back: null, portrait: "https://media/x.jpg", selfie: "https://media/selfie.jpg" } });
    expect(documentDetails({})).toBeNull();
  });
  it("tells a business who the document names and their date of birth, and the ID number only when handed in", () => {
    const row = { id: "v1", customer_id: "c1", status: "verified", result: decisionResult(approved()) };
    const plain = identityEvent(row, 2)!;
    expect(plain.data.person).toMatchObject({ full_name: "Ada Chidinma Okafor", date_of_birth: "1994-03-02", document: { type: "Passport" } });
    expect(JSON.stringify(plain)).not.toMatch(/1234567|media/);
    expect(identityEvent(row, 2, documentDetails(approved()))!.data).toMatchObject({ document_details: { number: "A01234567" } });
  });
  it("reports each kind of check from its parts", () => {
    expect(checkOf([])).toBe("not_run");
    expect(checkOf(undefined)).toBe("not_run");
    expect(checkOf([{ status: "Approved" }, { status: "Declined" }])).toBe("failed");
    expect(checkOf([{ status: "Approved" }, { status: "In Review" }])).toBe("review");
    expect(checkOf([{ status: "Approved" }, { status: "Not Finished" }])).toBe("pending");
  });
});

describe("name on the document", () => {
  it("needs the whole family name and one given name", () => {
    expect(sameIdentityName(ada, "OKAFOR Ada Chidinma")).toBe(true);
    expect(sameIdentityName({ first_name: "Adaeze Ngozi", last_name: "Okafor" }, "Ngozi Okafor")).toBe(true);
    expect(sameIdentityName({ first_name: "José", last_name: "García López" }, "JOSE GARCIA LOPEZ")).toBe(true);
    expect(sameIdentityName({ first_name: "Mary Jane", last_name: "Smith" }, "Mary Jane Jones")).toBe(false);
    expect(sameIdentityName(ada, "Okafor Chidinma")).toBe(false);
    expect(sameIdentityName({ first_name: "", last_name: "Okafor" }, "Ada Okafor")).toBe(false);
    expect(sameIdentityName(ada, "")).toBe(false);
  });
});

describe("customer identity status", () => {
  it("follows the check, but a verified customer survives a different failed check", () => {
    expect(customerKyc("pending", "pending", "verified")).toBe("verified");
    expect(customerKyc("pending", "pending", "declined")).toBe("declined");
    expect(customerKyc("verified", "pending", "declined")).toBeNull();
    expect(customerKyc("verified", "pending", "expired")).toBeNull();
    expect(customerKyc("verified", "verified", "expired")).toBe("expired"); // the check that verified them lapsed
  });
  it("lets a replaced check move only on a real decision, and never overrides the owner", () => {
    expect(mayApply({ status: "expired", reason: "superseded" }, "pending")).toBe(false);
    expect(mayApply({ status: "expired", reason: "superseded" }, "expired")).toBe(false);
    expect(mayApply({ status: "expired", reason: "superseded" }, "verified")).toBe(true);
    expect(mayApply({ status: "declined", reason: "owner_declined" }, "verified")).toBe(false);
    expect(mayApply({ status: "pending", reason: null }, "declined")).toBe(true);
  });
});

describe("hosted session", () => {
  it("accepts an https page or the app's own link, never a script or plain http", () => {
    for (const ok of ["https://app.example.com/done", "monex://kyc/done", "com.getmonex.app://done"]) expect(safeReturnUrl(ok), ok).toBe(true);
    for (const bad of ["http://app.example.com", "javascript:alert(1)", "javascript://x%0aalert(1)", "data:text/html,x", "file:///etc/passwd", "/relative", "not a url", "https://"]) expect(safeReturnUrl(bad), bad).toBe(false);
    expect(SessionInput.safeParse({ customer_id: "7a1c37cb-640b-4aeb-8678-37c6a3e2a2ad", return_url: "javascript:alert(1)" }).success).toBe(false);
    const ok = SessionInput.parse({ customer_id: "7a1c37cb-640b-4aeb-8678-37c6a3e2a2ad" });
    expect(ok).toMatchObject({ capabilities: ["identity"], expires_in_minutes: 60 });
    expect(SessionInput.safeParse({ customer_id: "7a1c37cb-640b-4aeb-8678-37c6a3e2a2ad", capabilities: ["transfers"] }).success).toBe(false); // only the listed capabilities; payments also need the customer's PIN
  });
  it("shows the right screen for each state", () => {
    const now = Date.parse("2026-12-16T12:00:00Z");
    const live = { expires_at: "2026-12-16T13:00:00Z" };
    const link = { status: "pending", provider_url: "https://verify.didit.me/session/x" };
    expect(hostedState(null, false, link, now)).toBe("expired");
    expect(hostedState({ expires_at: "2026-12-16T11:59:59Z" }, true, link, now)).toBe("expired");
    expect(hostedState(live, true, null, now)).toBe("verified");
    expect(hostedState(live, false, link, now)).toBe("verify");
    expect(hostedState(live, false, { status: "pending", provider_url: "http://evil" }, now)).toBe("unavailable");
    expect(hostedState(live, false, { status: "in_review" }, now)).toBe("in_review");
    expect(hostedState(live, false, { status: "declined" }, now)).toBe("declined");
    expect(hostedState(live, false, null, now)).toBe("unavailable");
    // A passed check that does not complete what the session was opened for is not shown as verified.
    expect(hostedState(live, false, { status: "verified" }, now)).toBe("unavailable");
  });
  it("sends the provider our check id and names, nothing else about the person", () => {
    expect(diditSessionPayload("v1", ada, "wf", "https://q/embed/t")).toEqual({ workflow_id: "wf", vendor_data: "v1", callback: "https://q/embed/t", expected_details: { first_name: "Ada", last_name: "Okafor" } });
  });
  it("refuses provider alerts outside five minutes", () => {
    const now = 1_774_970_000_000;
    expect(freshTimestamp("1774970000", now)).toBe(true);
    expect(freshTimestamp("1774969701", now)).toBe(true);
    expect(freshTimestamp("1774969699", now)).toBe(false);
    expect(freshTimestamp("1774970301", now)).toBe(false);
    for (const v of [null, "", "abc", "0"]) expect(freshTimestamp(v, now)).toBe(false);
  });
  it("tells the partner only about outcomes, and hides the result while pending", () => {
    expect(identityEvent({ id: "v1", customer_id: "c1", status: "pending" })).toBeNull();
    expect(identityEvent({ id: "v1", customer_id: "c1", status: "verified", name_match: true, result: { checks: { document: "passed" }, full_name: "Ada" }, decided_at: "t" }))
      .toEqual({ type: "identity.verified", event_id: "v1:verified", data: { verification_id: "v1", customer_id: "c1", status: "verified", reason: null, name_match: true, checks: { document: "passed" }, person: { first_name: null, last_name: null, full_name: "Ada", date_of_birth: null, nationality: null, document: { type: null, issuing_country: null, expires_on: null } }, decided_at: "t" } });
    expect(publicVerification({ id: "v1", status: "pending", result: { full_name: "x" }, created_at: "t" })?.result).toBeNull();
    expect(publicVerification(null)).toBeNull();
  });
});
