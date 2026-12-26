const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Bookmarks for half-open line selections", () => {
  let editor, instance;
  beforeEach(async (t) => {
    for (const method of ["openExternal", "openPath", "showItemInFolder", "openApplication"]) {
      t.mock.method(lumine.shell, method, async () => {});
    }
    t.mock.method(lumine.application, "openWindow", async () => {});
    globalThis.attachToDOM(lumine.workspace.getElement());
    const pack = await lumine.packages.activatePackage("bookmarks");
    editor = await lumine.workspace.open();
    editor.setText("first\nsecond\nthird");
    instance = pack.mainModule.provideBookmarks().getInstanceForEditor(editor);
  });

  it("does not toggle the bookmark on the following unselected line", () => {
    editor.setCursorBufferPosition([1, 1]);
    lumine.commands.dispatch(editor.getElement(), "bookmarks:toggle-bookmark");
    const following = instance.getAllBookmarks()[0];
    editor.setSelectedBufferRange([
      [0, 0],
      [1, 0],
    ]);
    assert.equal(editor.getSelectedText(), "first\n");
    lumine.commands.dispatch(editor.getElement(), "bookmarks:toggle-bookmark");
    assert.equal(following.isDestroyed(), false);
    assert.equal(instance.getAllBookmarks().length, 2);
  });

  it("still toggles an empty selection at column zero on its own line", () => {
    editor.setCursorBufferPosition([1, 0]);
    lumine.commands.dispatch(editor.getElement(), "bookmarks:toggle-bookmark");
    const bookmark = instance.getAllBookmarks()[0];
    assert.deepEqual(bookmark.getStartBufferPosition().toArray(), [1, 0]);
    lumine.commands.dispatch(editor.getElement(), "bookmarks:toggle-bookmark");
    assert.equal(instance.getAllBookmarks().length, 0);
  });

  it("keeps disjoint selections on adjacent physical lines as separate bookmarks", () => {
    editor.setSelectedBufferRanges([
      [
        [0, 0],
        [1, 0],
      ],
      [
        [1, 1],
        [1, 4],
      ],
    ]);
    assert.equal(editor.getSelections().length, 2);
    lumine.commands.dispatch(editor.getElement(), "bookmarks:toggle-bookmark");
    assert.equal(instance.getAllBookmarks().length, 2);
  });

  it("finds the preceding physical line instead of wrapping to a later bookmark", () => {
    editor.setSelectedBufferRange([
      [0, 0],
      [1, 0],
    ]);
    lumine.commands.dispatch(editor.getElement(), "bookmarks:toggle-bookmark");
    editor.setCursorBufferPosition([2, 1]);
    lumine.commands.dispatch(editor.getElement(), "bookmarks:toggle-bookmark");
    editor.setCursorBufferPosition([1, 1]);
    lumine.commands.dispatch(editor.getElement(), "bookmarks:jump-to-previous-bookmark");
    assert.equal(editor.getSelectedText(), "first\n");
  });

  it("labels a whole-line bookmark by its selected line in the picker", async () => {
    editor.setSelectedBufferRange([
      [0, 0],
      [1, 0],
    ]);
    lumine.commands.dispatch(editor.getElement(), "bookmarks:toggle-bookmark");
    await lumine.commands.dispatch(lumine.workspace.getElement(), "bookmarks:view-all");
    const main = lumine.packages.getActivePackage("bookmarks").mainModule;
    assert.ok(main.bookmarksView.selectList.getItems()[0].filterText.includes("untitled:1 "));
    assert.equal(
      main.bookmarksView.selectList.getElement().querySelector(".primary-text").textContent,
      "untitled:1",
    );
  });
});
