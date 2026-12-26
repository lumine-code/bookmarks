const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const fs = require("node:fs/promises");

describe("Bookmarks command availability", () => {
  let editor, fragment, view;
  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    await lumine.packages.activatePackage("bookmarks");
    editor = await lumine.workspace.open();
  });
  afterEach(async () => {
    view?.destroy();
    fragment?.destroy();
    editor.destroy();
    await lumine.packages.deactivatePackage("bookmarks");
    view = fragment = null;
  });
  it("does not advertise an unobserved non-pane editor", () => {
    fragment = lumine.workspace.buildTextEditor();
    lumine.workspace.getElement().appendChild(fragment.element);
    assert.equal(lumine.commands.canDispatch(fragment.element, "bookmarks:toggle-bookmark"), false);
    assert.equal(lumine.commands.canDispatch(editor.element, "bookmarks:toggle-bookmark"), true);
  });
  it("describes a saved bookmark without reading the filesystem", (t) => {
    const View = require("../../lib/bookmarks-view");
    view = new View([]);
    const filePath = path.resolve(__dirname, "../fixtures", "missing-review-file.txt");
    t.mock.method(editor, "getPath", () => filePath);
    const marker = editor.markBufferRange([
      [0, 0],
      [0, 0],
    ]);
    t.mock.method(fs, "stat", async () => {
      throw new Error("must not read during presentation");
    });
    assert.equal(view.fileTarget({ editor, marker }).path, filePath);
    assert.equal(fs.stat.mock.callCount(), 0);
    marker.destroy();
  });
  it("does not open a bookmark whose editor disappears during file validation", async (t) => {
    const View = require("../../lib/bookmarks-view");
    const openExternal = t.mock.fn();
    view = new View([], undefined, { getOpenExternal: () => ({ openExternal }) });
    t.mock.method(editor, "getPath", () => __filename);
    const marker = editor.markBufferRange([
      [0, 0],
      [0, 0],
    ]);
    const { promise, resolve: finish } = Promise.withResolvers();
    t.mock.method(fs, "stat", () => promise);
    const running = view.performFileAction({ editor, marker }, "external");
    editor.destroy();
    finish({ isFile: () => true });
    await running;
    assert.equal(openExternal.mock.callCount(), 0);
  });
  it("rejects a file action after a bookmark moves to another path and back", async (t) => {
    const View = require("../../lib/bookmarks-view");
    const openExternal = t.mock.fn();
    view = new View([], undefined, { getOpenExternal: () => ({ openExternal }) });
    const buffer = editor.getBuffer();
    buffer.setPath(__filename);
    const marker = editor.markBufferRange([
      [0, 0],
      [0, 0],
    ]);
    const validation = Promise.withResolvers();
    t.mock.method(fs, "stat", () => validation.promise);
    const running = view.performFileAction({ editor, marker }, "external");
    buffer.setPath(__filename + ".moved");
    buffer.setPath(__filename);
    validation.resolve({ isFile: () => true });
    await running;
    assert.equal(openExternal.mock.callCount(), 0);
  });

  it("declines the primary action for a stale bookmarked editor", async () => {
    const View = require("../../lib/bookmarks-view");
    view = new View([]);
    const marker = editor.markBufferRange([
      [0, 0],
      [0, 0],
    ]);
    await view.selectList.setItems([{ editor, marker }]);
    editor.destroy();
    assert.equal(
      (await view.selectList.getActionAvailability("bookmarks:open-bookmark")).status,
      "disabled",
    );
  });
});
