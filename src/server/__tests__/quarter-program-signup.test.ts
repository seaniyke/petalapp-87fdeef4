import { describe, expect, it, vi } from "vitest";
import { signUp } from "../rails/console.server";
import { SignUpInput } from "../rails/console";
import { programOf } from "@/lib/quarter-plan";

function backend() {
  let saved: Record<string, unknown> | null = null;
  const sb = {
    auth: { admin: { getUserById: vi.fn(async () => ({ data: { user: null } })) } },
    from: vi.fn(() => ({
      select: () => ({ eq: async () => ({ count: 0, error: null }) }),
      insert: (value: Record<string, unknown>) => {
        saved = value;
        return { select: () => ({ single: async () => ({ data: { ...value, id: "test-partner" }, error: null }) }) };
      },
    })),
  };
  return { sb, saved: () => saved };
}

describe("service program signup", () => {
  for (const [program, parts] of [["bank", []], ["cards", ["cards"]], ["wallet", ["crypto"]]] as const) {
    it(`saves ${program} atomically with the business, without live approval`, async () => {
      const db = backend();
      const result = await signUp(db.sb, "own-user", { name: "Program Example", program, brief: "Add this to my existing app" });
      expect(result.ok).toBe(true);
      expect(db.saved()).toMatchObject({ owner_user_id: "own-user", status: "testing", revenue_share_pct: 0, parts, brief: "Add this to my existing app" });
      if (result.ok) expect(programOf(result.partner.parts)).toBe(program);
      expect(db.saved()).not.toHaveProperty("card_funding");
      expect(db.saved()).not.toHaveProperty("launch_paid_at");
    });
  }
  // The standard app starts with the added services off: each is switched on under Services, where its price shows.
  it("keeps legacy registration as the bank, with the added services off", async () => {
    const db = backend();
    await signUp(db.sb, "own-user", { name: "Existing Client" });
    expect(db.saved()).toMatchObject({ parts: [], brief: null, status: "testing" });
  });
  it("rejects unknown programs instead of silently enabling everything", () => {
    expect(SignUpInput.safeParse({ name: "Example", program: "anything" }).success).toBe(false);
  });
  it("a duplicate owner cannot create another workspace", async () => {
    const db = backend();
    db.sb.from.mockReturnValueOnce({ select: () => ({ eq: async () => ({ count: 1, error: null }) }) } as ReturnType<typeof db.sb.from>);
    const result = await signUp(db.sb, "own-user", { name: "Another", program: "wallet" });
    expect(result).toMatchObject({ ok: false, code: "already_registered" });
    expect(db.saved()).toBeNull();
  });
});
