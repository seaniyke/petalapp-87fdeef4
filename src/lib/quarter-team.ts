/**
 * A business's own team on Quarter — pure rules, safe for pages and the server.
 *
 * The owner invites people as support or operations. Neither role can reach the business's money, keys, prices or
 * settings, and there is no compliance role: identity checks and levels are Quarter's alone.
 */
export const STAFF_ROLES = ["support", "operations"] as const;
export type StaffRole = (typeof STAFF_ROLES)[number];
/** Who a signed-in person is for the business on screen. `admin` is Quarter's own owner. */
export type ConsoleRole = "admin" | "owner" | StaffRole;
export const isStaff = (role: unknown): role is StaffRole => role === "support" || role === "operations";

export const ROLE_LABEL: Record<StaffRole, string> = { support: "Support", operations: "Operations" };
export const ROLE_HINT: Record<StaffRole, string> = {
  support: "Answers customers and looks a customer up.",
  operations: "Everything support does, plus every payment and its download.",
};

/** The dashboard screens a team member may open. Everything else belongs to the owner. */
export type Area = "inbox" | "customers" | "payments";
const STAFF_AREAS: Record<StaffRole, readonly Area[]> = { support: ["inbox", "customers"], operations: ["inbox", "customers", "payments"] };
export function roleMay(role: unknown, area: Area): boolean {
  if (role === "admin" || role === "owner") return true;
  return isStaff(role) && STAFF_AREAS[role].includes(area);
}

/** The most people a business may add. */
export const MAX_MEMBERS = 25;

/** The dashboard address each screen lives at. */
export const AREA_PATH: Record<Area, "/dashboard/inbox" | "/dashboard/customers" | "/dashboard/payments"> = { inbox: "/dashboard/inbox", customers: "/dashboard/customers", payments: "/dashboard/payments" };
/** Whether a team member may be on this dashboard address; the owner may be anywhere. */
export function pathAllowed(role: unknown, pathname: string): boolean {
  if (!isStaff(role)) return true;
  const path = pathname.replace(/\/+$/, "");
  // A business's thrift groups, its customers' savings goals and its money from abroad are part of Customers.
  return STAFF_AREAS[role].some((a) => path === AREA_PATH[a] || (a === "customers" && (path === "/dashboard/groups" || path === "/dashboard/abroad" || path === "/dashboard/savings")));
}
