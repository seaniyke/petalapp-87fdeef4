import { describe, expect, it } from "vitest";
import { diditEmbedUrl, diditLayoutHeight, diditMessage } from "@/lib/didit-embed";

describe("the embedded identity check", () => {
  it("uses Didit's embedded presentation only on its own https page", () => {
    expect(diditEmbedUrl("https://verify.didit.me/session/abc")).toBe("https://verify.didit.me/session/abc?sdk_presentation=embedded");
    expect(diditEmbedUrl("https://evil.example/session/abc")).toBeNull();
    expect(diditEmbedUrl("http://verify.didit.me/session/abc")).toBeNull();
    expect(diditEmbedUrl("https://user@verify.didit.me/session/abc")).toBeNull();
  });
  it("reads the provider's nested event payload, not a look-alike message", () => {
    expect(diditMessage({ type: "didit:completed", data: { sessionId: "s1", status: "Approved" } })).toEqual({ type: "didit:completed", data: { sessionId: "s1", status: "Approved" } });
    expect(diditMessage({ type: "verification_complete", data: { status: "Approved" } })).toBeNull();
    expect(diditMessage(null)).toBeNull();
  });
  it("accepts layout height directly or inside the older nested envelope", () => {
    expect(diditLayoutHeight({ type: "didit:layout", data: { contentHeight: 612 } })).toBe(612);
    expect(diditLayoutHeight({ type: "didit:layout", data: { data: { contentHeight: 700 } } })).toBe(700);
    expect(diditLayoutHeight({ type: "didit:layout", data: { contentHeight: "700" } })).toBeNull();
  });
});
