import { describe, expect, it } from "vitest";
import { LIST_PAGE, LIST_PAGE_MAX, needsMore, pageCountOf, pageLimit, pageOf } from "@/lib/paging";
import { INBOX_PAGE } from "@/server/rails/support";
import { OVERSIGHT_PAGE } from "@/server/rails/oversight";
import { hostedActivity } from "@/server/rails/hosted";

// Owner's rule, 30 Dec 2026: no list shows more than three or four lines; it is paged on the screen and the server.
describe("short lists everywhere", () => {
  it("a page is four lines", () => {
    expect(LIST_PAGE).toBe(4);
    expect(INBOX_PAGE).toBe(4);
    expect(OVERSIGHT_PAGE).toBe(4);
  });

  it("the server never hands out more than it allows, whatever is asked", () => {
    expect(pageLimit(undefined)).toBe(4);
    expect(pageLimit(4)).toBe(4);
    expect(pageLimit(50)).toBe(LIST_PAGE_MAX);
    expect(pageLimit(5000)).toBe(LIST_PAGE_MAX);
    expect(pageLimit(0)).toBe(4);
    expect(pageLimit(-3)).toBe(4);
    expect(pageLimit("abc")).toBe(4);
    expect(pageLimit(2.5)).toBe(4);
  });

  it("ten rows make three pages of four, four and two", () => {
    const rows = Array.from({ length: 10 }, (_, i) => i + 1);
    expect(pageCountOf(rows.length)).toBe(3);
    expect(pageOf(rows, 1)).toEqual([1, 2, 3, 4]);
    expect(pageOf(rows, 2)).toEqual([5, 6, 7, 8]);
    expect(pageOf(rows, 3)).toEqual([9, 10]);
    expect(pageOf(rows, 4)).toEqual([]);
    expect(pageCountOf(0)).toBe(1);
  });

  it("asks the server for more only when the next page is not on the screen yet", () => {
    expect(needsMore(4, 1, true)).toBe(true);
    expect(needsMore(8, 1, true)).toBe(false);
    expect(needsMore(6, 1, true)).toBe(true);
    expect(needsMore(4, 1, false)).toBe(false);
  });

  it("a customer's home screen shows at most four recent payments", () => {
    const rows = Array.from({ length: 10 }, (_, i) => ({ direction: "credit", amount: "100.00", narration: `Payment ${i}`, at: "2026-12-16T10:00:00Z" }));
    expect(hostedActivity(rows, LIST_PAGE)).toHaveLength(4);
  });
});
