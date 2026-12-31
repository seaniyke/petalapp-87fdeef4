/**
 * Thrift groups (ajo, esusu): people pay a set amount on a schedule and each takes a turn receiving everyone's
 * payment. Pure rules, shared by the server, the customer app and practice mode.
 *
 * No money is ever held for a group. A contribution is an ordinary in-app transfer from the member paying to the
 * member whose turn it is, so limits, fees, repeat protection and the ledger stay with the transfer itself. The
 * database decides who is in a group, whose turn it is and whether a round is paid; `dueOn` here mirrors its
 * `rails_thrift_due` for practice mode and tests.
 */
import { z } from "zod";

export const FREQUENCIES = ["daily", "weekly", "monthly"] as const;
export type Frequency = (typeof FREQUENCIES)[number];
export const FREQUENCY_WORDS: Record<Frequency, { every: string; label: string }> = {
  daily: { every: "every day", label: "Daily" },
  weekly: { every: "every week", label: "Weekly" },
  monthly: { every: "every month", label: "Monthly" },
};
export const THRIFT_MIN_NGN = 100;
export const THRIFT_MAX_NGN = 5_000_000;
export const THRIFT_MIN_MEMBERS = 2;
export const THRIFT_MAX_MEMBERS = 30;

export type RoundState = "yours" | "paid" | "processing" | "due" | "upcoming";
export type ThriftRound = { round: number; due: string; /** Its day has arrived. */ open: boolean; to: string; yours: boolean; paid: number; state: RoundState };
export type ThriftMember = { id: string; name: string; position: number | null; me: boolean; owner: boolean };
export type ThriftGroup = {
  id: string; name: string; amount: string; frequency: Frequency; slots: number; status: "open" | "running" | "closed";
  order: "joined" | "random"; code: string | null; mine: boolean; starts_on: string | null;
  members: ThriftMember[]; rounds: ThriftRound[];
  /** What the business adds to each payment, in naira. */
  fee?: string;
};

export const ThriftCreateInput = z.object({
  name: z.string().trim().min(2, "Give the group a name.").max(60),
  amount: z.string().regex(/^\d{3,7}$/, "Use whole naira, from ₦100.").refine((v) => Number(v) >= THRIFT_MIN_NGN && Number(v) <= THRIFT_MAX_NGN, "Use an amount between ₦100 and ₦5,000,000."),
  frequency: z.enum(FREQUENCIES),
  slots: z.number().int().min(THRIFT_MIN_MEMBERS, "A group needs at least 2 people.").max(THRIFT_MAX_MEMBERS, "A group can have up to 30 people."),
  order: z.enum(["joined", "random"]).default("joined"),
}).strict();
export const ThriftJoinInput = z.object({ code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{7}$/, "A group code has 7 letters and numbers.") }).strict();

/** Whether someone's own words describe a thrift product: saving in a group and taking turns. */
export const wantsThrift = (text: string): boolean => /\b(thrift|ajo|adashe|esusu|susu|osusu|rotating savings?|contribution (club|group|circle)s?|savings? (club|circle|group)s?)\b/i.test(text);

/** What a business's product is built around, which decides the screen its customers' app opens on. */
export type Lead = "thrift" | "remittance" | "wallet" | "crypto" | "savings" | "akawo";
/** A thrift or savings product leads with it only while it is really switched on for the business; remittance and digital bank follow product_type. */
export const leadOf = (p: { thrift?: unknown; savings?: unknown; akawo?: unknown; product_type?: unknown } | null | undefined): Lead | null =>
  (p?.thrift === true && p.product_type === "thrift" ? "thrift" : p?.akawo === true && p.product_type === "akawo" ? "akawo" : p?.savings === true && p.product_type === "savings" ? "savings" : p?.product_type === "remittance" ? "remittance" : p?.product_type === "wallet" ? "wallet" : p?.product_type === "crypto" ? "crypto" : null);

/** Today in Lagos as YYYY-MM-DD: the day a round falls due is a Lagos day. */
export const lagosToday = (nowMs: number): string => new Date(nowMs + 3_600_000).toISOString().slice(0, 10);

/** The day a round falls due: the first on the start day, each later one a day, a week or a month after the last. */
export function dueOn(start: string, frequency: Frequency, round: number): string {
  const [y = 1970, m = 1, d = 1] = start.split("-").map(Number);
  const n = round - 1;
  if (frequency !== "monthly") return new Date(Date.UTC(y, m - 1, d + n * (frequency === "daily" ? 1 : 7))).toISOString().slice(0, 10);
  // A month later on the same day, or the month's last day when it is shorter (31 Jan, then 28 Feb).
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
}

/** What one member receives on their turn: everyone else's payment. */
export const potOf = (g: Pick<ThriftGroup, "amount" | "members">): number => Number(g.amount) * Math.max(0, g.members.length - 1);

/** The one thing a member most needs to know about a group right now. */
export function nextUp(g: ThriftGroup): { kind: "due" | "processing" | "yours" | "upcoming" | "waiting" | "done"; round?: ThriftRound } {
  if (g.status !== "running") return { kind: "waiting" };
  const due = g.rounds.find((r) => r.state === "due");
  if (due) return { kind: "due", round: due };
  const processing = g.rounds.find((r) => r.state === "processing");
  if (processing) return { kind: "processing", round: processing };
  // Their own turn counts only once its day has arrived and someone still has to pay them.
  const mine = g.rounds.find((r) => r.yours && r.open && r.paid < g.members.length - 1);
  if (mine) return { kind: "yours", round: mine };
  const later = g.rounds.find((r) => !r.open);
  return later ? { kind: "upcoming", round: later } : { kind: "done" };
}

// ───── The business owner's view: every group, and who is behind ─────
export type DeskGroup = {
  id: string; name: string; amount: string; frequency: Frequency; slots: number; status: "open" | "running";
  members: number; /** Payments whose round's day has passed without being paid. */ missed: number;
  /** How many rounds' days have arrived; null before the group starts. */ round: number | null;
  next_due: string | null; starts_on: string | null; created_at: string; /** Every round's day has come and everyone has paid. */ done: boolean;
};
export type DeskSummary = { total: number; running: number; people: number; missed: number; groups: DeskGroup[] };
export type DeskGroupDetail = {
  id: string; name: string; amount: string; frequency: Frequency; slots: number; status: "open" | "running" | "closed"; order: "joined" | "random"; starts_on: string | null; created_at: string;
  members: Array<{ id: string; name: string; position: number | null; owner: boolean; missed: number }>;
  rounds: Array<{ round: number; due: string; open: boolean; late: boolean; to: string; to_id: string; paid: number; processing: number; unpaid: Array<{ id: string; name: string }> }>;
};
/** How a group stands, in the words its owner reads. Overdue comes first: it is the one thing that needs them. */
export function deskState(g: Pick<DeskGroup, "status" | "missed" | "done">): { label: string; tone: "late" | "good" | "quiet" } {
  if (g.status === "open") return { label: "Not started", tone: "quiet" };
  if (g.missed > 0) return { label: `${g.missed} overdue`, tone: "late" };
  return g.done ? { label: "Finished", tone: "quiet" } : { label: "On track", tone: "good" };
}
/** One line on where a round stands for the owner: everyone paid, who is still to pay, or that its day has not come. */
export function deskRoundLine(r: DeskGroupDetail["rounds"][number], members: number): string {
  const others = Math.max(0, members - 1);
  if (!r.open) return "Not open yet";
  if (r.unpaid.length === 0) return `All ${others} paid`;
  const names = r.unpaid.slice(0, 2).map((u) => u.name).join(", ") + (r.unpaid.length > 2 ? ` and ${r.unpaid.length - 2} more` : "");
  return `${r.paid} of ${others} paid · ${r.late ? "Overdue" : "Waiting for"}: ${names}`;
}

// ───── Practice mode: the same screens, answered in the browser with made-up members and no money ─────
export type PracticeThrift = {
  id: string; name: string; amount: number; frequency: Frequency; slots: number; order: "joined" | "random"; status: "open" | "running";
  code: string; startsOn: string | null; /** Everyone's name in turn order once started; the tester is at `meAt`. */ members: string[]; meAt: number;
  paid: number[]; received: boolean; /** Days the tester skipped ahead to see later rounds. */ shift: number;
};
const SAMPLE = ["Ada O.", "Tunde B.", "Ngozi E.", "Emeka U.", "Bisi A.", "Chidi N.", "Fatima S.", "Kunle D.", "Amaka I.", "Yusuf M."];
const addDays = (day: string, n: number) => { const [y = 1970, m = 1, d = 1] = day.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function practiceView(g: PracticeThrift, today: string): ThriftGroup {
  const now = addDays(today, g.shift), others = g.members.length - 1;
  const rounds: ThriftRound[] = g.status === "running" && g.startsOn ? g.members.map((name, i) => {
    const round = i + 1, due = dueOn(g.startsOn!, g.frequency, round), reached = due <= now, yours = i === g.meAt, paidByMe = g.paid.includes(round);
    return { round, due, open: reached, to: name, yours, paid: reached ? (yours ? others : others - 1 + (paidByMe ? 1 : 0)) : 0, state: yours ? "yours" : paidByMe ? "paid" : reached ? "due" : "upcoming" };
  }) : [];
  return {
    id: g.id, name: g.name, amount: g.amount.toFixed(2), frequency: g.frequency, slots: g.slots, status: g.status, order: g.order, code: g.status === "open" ? g.code : null, mine: true, starts_on: g.startsOn,
    members: g.members.map((name, i) => ({ id: `m${i}`, name, position: g.status === "running" ? i + 1 : null, me: i === g.meAt, owner: i === g.meAt })), rounds, fee: "0.00",
  };
}

type Refusal = { ok: false; explained: { title: string; body: string; nothingMoved: true; actions: never[] } };
const no = (title: string, body: string): Refusal => ({ ok: false, explained: { title, body, nothingMoved: true, actions: [] } });
export type PracticeThriftOut = { groups: PracticeThrift[]; result: unknown; debit?: { amount: number; note: string }; credit?: { amount: number; note: string } };

/** One thrift action in practice mode. The caller has already checked the PIN for `thrift.pay`. */
export function practiceThrift(groups: PracticeThrift[], fn: string, input: Record<string, unknown>, ctx: { today: string; id: () => string; me: string; balance: number }): PracticeThriftOut {
  const home = (list: PracticeThrift[]) => ({ ok: true as const, groups: list.map((g) => practiceView(g, ctx.today)), practice: true });
  const stay = (result: unknown): PracticeThriftOut => ({ groups, result });
  const find = () => groups.find((g) => g.id === input["group"]);
  const swap = (g: PracticeThrift) => groups.map((x) => (x.id === g.id ? g : x));
  /** The tester's own turn pays out once its day arrives. */
  const settle = (g: PracticeThrift): { g: PracticeThrift; credit?: { amount: number; note: string } } => {
    if (g.status !== "running" || !g.startsOn || g.received || dueOn(g.startsOn, g.frequency, g.meAt + 1) > addDays(ctx.today, g.shift)) return { g };
    return { g: { ...g, received: true }, credit: { amount: g.amount * (g.members.length - 1), note: `${g.name} · your turn` } };
  };
  if (fn === "thrift.home") return stay(home(groups));
  if (fn === "thrift.join") return stay(no("Joining works once you are live", "Your customers join each other's groups with a code. In practice mode, start a group of your own to see it run."));
  if (fn === "thrift.create") {
    const b = ThriftCreateInput.safeParse(input);
    if (!b.success) return stay(no("Check the details", b.error.issues[0]?.message ?? "Something is missing."));
    if (groups.length >= 10) return stay(no("That's the most groups you can be in", "Close one before starting another."));
    const others = Array.from({ length: b.data.slots - 1 }, (_, i) => SAMPLE[i % SAMPLE.length]!);
    const id = ctx.id();
    const g: PracticeThrift = { id, name: b.data.name, amount: Number(b.data.amount), frequency: b.data.frequency, slots: b.data.slots, order: b.data.order, status: "open", code: id.replace(/[^a-z0-9]/gi, "").slice(0, 7).toUpperCase().padEnd(7, "7"), startsOn: null, members: [ctx.me, ...others], meAt: 0, paid: [], received: false, shift: 0 };
    return { groups: [g, ...groups], result: { ok: true, id } };
  }
  const g = find();
  if (!g) return stay(no("That group isn't here", "Nothing was changed."));
  if (fn === "thrift.leave") return g.status === "open" ? { groups: groups.filter((x) => x.id !== g.id), result: { ok: true, closed: true } } : stay(no("This group has started", "A group that has started runs until everyone has had their turn."));
  if (fn === "thrift.start") {
    if (g.status !== "open") return stay(no("This group has started", "Nothing was changed."));
    const others = g.members.filter((_, i) => i !== g.meAt);
    // "Random" in practice puts the tester in the middle, so paying and being paid are both seen.
    const meAt = g.order === "random" ? Math.floor(others.length / 2) : 0;
    const members = [...others.slice(0, meAt), g.members[g.meAt]!, ...others.slice(meAt)];
    const done = settle({ ...g, status: "running", startsOn: ctx.today, members, meAt, shift: 0 });
    return { groups: swap(done.g), result: { ok: true }, ...(done.credit ? { credit: done.credit } : {}) };
  }
  if (fn === "thrift.skip") {
    if (g.status !== "running" || !g.startsOn) return stay({ ok: false });
    const now = addDays(ctx.today, g.shift);
    const next = g.members.map((_, i) => dueOn(g.startsOn!, g.frequency, i + 1)).find((d) => d > now);
    if (!next) return stay({ ok: false });
    const done = settle({ ...g, shift: g.shift + daysBetween(now, next) });
    return { groups: swap(done.g), result: { ok: true }, ...(done.credit ? { credit: done.credit } : {}) };
  }
  if (fn === "thrift.pay") {
    const round = Number(input["round"]), view = practiceView(g, ctx.today).rounds.find((r) => r.round === round);
    if (!view || view.state === "upcoming") return stay(no("That round isn't due yet", "Nothing was moved."));
    if (view.state === "yours") return stay(no("This is your turn", "The others pay you this round. Nothing was moved."));
    if (view.state === "paid") return stay({ ok: true, status: "paid" });
    if (ctx.balance < g.amount) return stay(no("Not enough money", "Add practice money from your home screen, then pay this round. Nothing was moved."));
    return { groups: swap({ ...g, paid: [...g.paid, round] }), result: { ok: true, status: "paid" }, debit: { amount: g.amount, note: `${g.name} · round ${round} to ${view.to}` } };
  }
  return stay({ ok: false });
}
