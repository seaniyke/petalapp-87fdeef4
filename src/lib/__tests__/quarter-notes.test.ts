import { describe, expect, it } from "vitest";
import { noteKey, visibleNotes } from "@/components/quarter/Notes";

const fee = { id: "exchange-fee", title: "You aren't charging an exchange fee on crypto", body: "b" };
const level = (n: number, of: number) => ({ id: "level1", title: `${n} of your ${of} customers are still on level 1`, body: "b" });

describe("dashboard notes", () => {
  it("hides a dismissed note and keeps the others", () => {
    expect(visibleNotes([level(1, 2), fee], [noteKey(level(1, 2))])).toEqual([fee]);
  });
  it("brings a dismissed note back when its numbers change", () => {
    expect(visibleNotes([level(3, 5), fee], [noteKey(level(1, 2))])).toEqual([level(3, 5), fee]);
  });
});
