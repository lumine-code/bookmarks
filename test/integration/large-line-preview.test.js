const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { TextBuffer } = require("lumine");

describe("bounded bookmark previews", () => {
  it("shows a bounded, marked excerpt around the bookmarked column", (t) => {
    const buffer = new TextBuffer({ text: "x".repeat(100000) + "TARGET" + "y".repeat(100000) });
    const marker = buffer.markPosition([0, 100000]);
    try {
      t.mock.method(buffer, "lineForRow", () => {
        throw new Error("whole bookmark line");
      });
      const text = require("../../lib/line-preview")(
        { getBuffer: () => buffer },
        { getStartBufferPosition: () => marker.getStartPosition() },
      );
      assert.ok(text.length <= 1028);
      assert.ok(text.includes("TARGET"));
      assert.equal(text.startsWith("…"), true);
      assert.equal(text.endsWith("…"), true);
    } finally {
      marker.destroy();
      buffer.destroy();
    }
  });

  it("keeps ordinary short lines intact and does not split surrogate pairs", () => {
    const buffer = new TextBuffer({ text: "  short line  \n" + "😀".repeat(3000) });
    const first = buffer.markPosition([0, 3]);
    const second = buffer.markPosition([1, 1001]);
    const preview = require("../../lib/line-preview");
    try {
      assert.equal(
        preview(
          { getBuffer: () => buffer },
          { getStartBufferPosition: () => first.getStartPosition() },
        ),
        "short line",
      );
      const text = preview(
        { getBuffer: () => buffer },
        { getStartBufferPosition: () => second.getStartPosition() },
      );
      assert.equal(text.startsWith("…😀"), true);
      assert.equal(text.endsWith("😀…"), true);
    } finally {
      first.destroy();
      second.destroy();
      buffer.destroy();
    }
  });
});
