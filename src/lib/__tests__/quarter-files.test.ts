import { describe, expect, it } from "vitest";
import { FILES_MAX, FILE_MAX_BYTES, fileRefusal } from "../quarter-files";

describe("what a visitor may attach on Quarter's front page", () => {
  it("takes pictures, PDFs and documents", () => {
    expect(fileRefusal({ name: "plan.pdf", type: "application/pdf", size: 2_000 }, 0)).toBeNull();
    expect(fileRefusal({ name: "logo.png", type: "image/png", size: 2_000 }, 0)).toBeNull();
    expect(fileRefusal({ name: "notes.docx", type: "", size: 2_000 }, 0)).toBeNull();
  });
  it("refuses a sixth file", () => {
    expect(fileRefusal({ name: "a.pdf", type: "application/pdf", size: 10 }, FILES_MAX - 1)).toBeNull();
    expect(fileRefusal({ name: "a.pdf", type: "application/pdf", size: 10 }, FILES_MAX)).toMatch(/up to 5/);
  });
  it("refuses a file over 10 MB and an empty one", () => {
    expect(fileRefusal({ name: "a.pdf", type: "application/pdf", size: FILE_MAX_BYTES }, 0)).toBeNull();
    expect(fileRefusal({ name: "a.pdf", type: "application/pdf", size: FILE_MAX_BYTES + 1 }, 0)).toMatch(/too large/);
    expect(fileRefusal({ name: "a.pdf", type: "application/pdf", size: 0 }, 0)).toMatch(/empty/);
  });
  it("refuses programs and pages, whatever they are named", () => {
    expect(fileRefusal({ name: "run.exe", type: "application/x-msdownload", size: 10 }, 0)).toMatch(/cannot be attached/);
    expect(fileRefusal({ name: "page.pdf", type: "text/html", size: 10 }, 0)).toMatch(/cannot be attached/);
    expect(fileRefusal({ name: "drawing.svg", type: "image/svg+xml", size: 10 }, 0)).toMatch(/cannot be attached/);
    expect(fileRefusal({ name: "script.js", type: "", size: 10 }, 0)).toMatch(/cannot be attached/);
  });
});
