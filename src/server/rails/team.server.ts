/**
 * A business's own team: who is on it, inviting someone by email, changing their role and taking them off. Only
 * the owner (or Quarter's owner) reaches these; the server functions decide that before calling here. A person
 * is linked the moment an account with a confirmed email exists, otherwise the first time they sign in with it.
 */
import * as React from "react";
import { z } from "zod";
import { MAX_MEMBERS, ROLE_LABEL, STAFF_ROLES, isStaff, type StaffRole } from "@/lib/quarter-team";
import { QuarterTeamInviteEmail, teamInviteSubject } from "@/lib/email-templates/quarter-team";
import { inviteEmail } from "./console";
import { within } from "./time-box";

type Fail = { ok: false; code: string; message: string };
const fail = (code: string, message: string): Fail => ({ ok: false, code, message });
const MEMBER = "id, email, user_id, role, name, joined_at, created_at";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const TeamInvite = z.object({
  email: z.string().max(200).refine((v) => inviteEmail(v) !== null, "an email address"),
  role: z.enum(STAFF_ROLES),
  name: z.string().trim().max(60).regex(/^[\p{L}\p{N} .'-]*$/u, "letters, numbers and simple punctuation only").default(""),
});

export function publicMember(m: any) {
  return {
    id: String(m.id), email: String(m.email ?? ""), role: (isStaff(m.role) ? m.role : "support") as StaffRole,
    name: typeof m.name === "string" && m.name ? m.name : null, joined: Boolean(m.user_id), added_at: String(m.created_at ?? ""),
  };
}
export type TeamMember = ReturnType<typeof publicMember>;

/** The businesses this person works for; a failed lookup must not look like a new account. */
export async function memberships(sb: any, userId: string): Promise<{ partner_id: string; role: StaffRole }[]> {
  const { data, error } = await sb.from("rails_partner_members").select("partner_id, role").eq("user_id", userId).limit(50);
  if (error) throw new Error("We could not load your team access. Try again.");
  return (data ?? []).filter((r: any) => isStaff(r.role)).map((r: any) => ({ partner_id: String(r.partner_id), role: r.role as StaffRole }));
}

/** This person as a member of this business, or null. */
export async function memberOf(sb: any, partnerId: string, userId: string): Promise<{ role: StaffRole; name: string | null; email: string } | null> {
  const { data } = await sb.from("rails_partner_members").select("role, name, email").eq("partner_id", partnerId).eq("user_id", userId).maybeSingle();
  return data && isStaff(data.role) ? { role: data.role, name: typeof data.name === "string" && data.name ? data.name : null, email: String(data.email ?? "") } : null;
}

/** Links every invitation waiting for this confirmed email to the person who has just signed in with it. */
export async function claimMemberInvites(sb: any, userId: string, email: string): Promise<number> {
  try {
    const { data } = await sb.from("rails_partner_members").update({ user_id: userId, joined_at: new Date().toISOString() }).eq("email", email).is("user_id", null).select("id");
    return data?.length ?? 0;
  } catch { return 0; }
}

export async function listTeam(sb: any, partnerId: string): Promise<TeamMember[]> {
  const { data } = await sb.from("rails_partner_members").select(MEMBER).eq("partner_id", partnerId).order("created_at", { ascending: true }).order("id", { ascending: true }).limit(MAX_MEMBERS + 5);
  return (data ?? []).map(publicMember);
}

async function emailInvite(sb: any, partner: { id: string; name: string }, member: { id: string; email: string; role: StaffRole }, origin: string): Promise<boolean> {
  try {
    return await within((async () => {
      const { deliver, sent } = await import("./credit-email.server");
      const reference = `quarter-team-invite-${member.id}`;
      if (await sent(sb, reference)) return false;
      const d = { businessName: partner.name, role: ROLE_LABEL[member.role], email: member.email, url: `${origin.replace(/\/+$/, "")}/dashboard` };
      return await deliver(member.email, partner.id, reference, teamInviteSubject(d), React.createElement(QuarterTeamInviteEmail, d), "account");
    })(), false);
  } catch { return false; }
}

/** Adds someone to the team. The invitation email is a courtesy: the person is on the team whether or not it arrives. */
export async function inviteMember(sb: any, partner: { id: string; name: string }, actorId: string, input: unknown, origin: string) {
  const parsed = TeamInvite.safeParse(input);
  if (!parsed.success) return fail("invalid_member", parsed.error.issues[0]?.message === "an email address" ? "Enter a full email address." : "Check the name and try again.");
  const email = inviteEmail(parsed.data.email)!;
  const { accountFor } = await import("./console.server");
  const { ownerAddress } = await import("./owner-email.server");
  const owner = await ownerAddress(sb, partner.id);
  if (owner?.to.trim().toLowerCase() === email) return fail("is_owner", "That is the owner's own email. The owner already has everything.");
  const { count, error: countError } = await sb.from("rails_partner_members").select("id", { count: "exact", head: true }).eq("partner_id", partner.id);
  if (countError) return fail("not_saved", "Your team could not be checked. Try again.");
  if ((count ?? 0) >= MAX_MEMBERS) return fail("team_full", `A business can have ${MAX_MEMBERS} team members. Take someone off first.`);
  const found = await accountFor(sb, email);
  if (found === undefined) return fail("lookup_failed", "Accounts could not be searched. Try again.");
  // Only an email its owner has confirmed is linked now; anyone else is linked when they sign in with it.
  const userId = found?.confirmed ? found.id : null;
  const { data, error } = await sb.from("rails_partner_members").insert({
    partner_id: partner.id, email, role: parsed.data.role, name: parsed.data.name || null, invited_by: actorId,
    user_id: userId, joined_at: userId ? new Date().toISOString() : null,
  }).select(MEMBER).single();
  if (error || !data) return String(error?.code) === "23505" ? fail("already_added", "That person is already on your team.") : fail("not_saved", "They could not be added. Try again.");
  const member = publicMember(data);
  const emailed = await emailInvite(sb, partner, member, origin);
  return { ok: true as const, member, emailed };
}

export async function setMemberRole(sb: any, partnerId: string, memberId: string, role: unknown) {
  if (!UUID.test(memberId) || !isStaff(role)) return fail("invalid_member", "Choose support or operations.");
  const { data, error } = await sb.from("rails_partner_members").update({ role }).eq("partner_id", partnerId).eq("id", memberId).select(MEMBER).maybeSingle();
  if (error) return fail("not_saved", "That could not be saved. Try again.");
  return data ? { ok: true as const, member: publicMember(data) } : fail("not_found", "That person is no longer on your team.");
}

/** Takes someone off the team. Their next request is refused: every dashboard call re-reads who they are. */
export async function removeMember(sb: any, partnerId: string, memberId: string) {
  if (!UUID.test(memberId)) return fail("not_found", "That person is no longer on your team.");
  const { data, error } = await sb.from("rails_partner_members").delete().eq("partner_id", partnerId).eq("id", memberId).select("id").maybeSingle();
  if (error) return fail("not_saved", "They could not be taken off. Try again.");
  return data ? { ok: true as const } : fail("not_found", "That person is no longer on your team.");
}

/** Where a business's team is reached about a waiting customer: its owner and every member who has signed in. */
export async function teamAddresses(sb: any, partnerId: string): Promise<string[]> {
  const out = new Set<string>();
  try {
    const { ownerAddress } = await import("./owner-email.server");
    const owner = await ownerAddress(sb, partnerId);
    if (owner?.to) out.add(owner.to.trim().toLowerCase());
    const { data } = await sb.from("rails_partner_members").select("email").eq("partner_id", partnerId).not("user_id", "is", null).limit(MAX_MEMBERS);
    for (const m of data ?? []) { const e = inviteEmail(m.email); if (e) out.add(e); }
  } catch { /* whoever was found is told */ }
  return [...out].slice(0, MAX_MEMBERS + 1);
}
