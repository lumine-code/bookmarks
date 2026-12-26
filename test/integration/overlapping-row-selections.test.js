const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Bookmarks for disjoint selections sharing rows", () => {
  let editor, bookmarks;

  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"]) {
      t.mock.method(lumine.shell, method, async () => {});
    }
    t.mock.method(lumine.application, "openWindow", async () => {});
    globalThis.attachToDOM(lumine.workspace.getElement());
    const pack = await lumine.packages.activatePackage("bookmarks");
    editor = await lumine.workspace.open();
    editor.setText("alpha\nbeta\ngamma\ndelta");
    bookmarks = pack.mainModule.provideBookmarks().getInstanceForEditor(editor);
  });

  it("includes the final rows of both selections in one bookmark", (t) => {
    editor.setSelectedBufferRanges([
      [
        [0, 0],
        [1, 1],
      ],
      [
        [1, 2],
        [2, 5],
      ],
    ]);
    assert.equal(editor.getSelections().length, 2);
    const changed = t.mock.fn();
    const subscription = bookmarks.onDidChangeBookmarks(changed);
    try {
      lumine.commands.dispatch(editor.getElement(), "bookmarks:toggle-bookmark");
      const markers = bookmarks.getAllBookmarks();
      assert.equal(markers.length, 1);
      const range = markers[0].getBufferRange();
      assert.deepEqual(
        [range.start.toArray(), range.end.toArray()],
        [
          [0, 0],
          [2, 5],
        ],
      );
      assert.equal(changed.mock.callCount(), 1);
      lumine.commands.dispatch(editor.getElement(), "bookmarks:toggle-bookmark");
      assert.deepEqual(bookmarks.getAllBookmarks(), []);
      assert.equal(changed.mock.callCount(), 2);
    } finally {
      subscription.dispose();
    }
  });

  it("includes every row in a chain of overlapping row ranges", () => {
    editor.setSelectedBufferRanges([
      [
        [0, 0],
        [1, 1],
      ],
      [
        [1, 2],
        [2, 1],
      ],
      [
        [2, 2],
        [3, 5],
      ],
    ]);
    assert.equal(editor.getSelections().length, 3);
    lumine.commands.dispatch(editor.getElement(), "bookmarks:toggle-bookmark");
    const markers = bookmarks.getAllBookmarks();
    assert.equal(markers.length, 1);
    const range = markers[0].getBufferRange();
    assert.deepEqual(
      [range.start.toArray(), range.end.toArray()],
      [
        [0, 0],
        [3, 5],
      ],
    );
  });
});
