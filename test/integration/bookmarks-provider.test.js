const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Bookmarks provider", () => {
  let workspaceElement, editorElement, editor, bookmarks, provider;

  beforeEach(async (t) => {
    t.mock.method(window, "setImmediate", (fn) => fn());
    workspaceElement = lumine.views.getView(lumine.workspace);

    await lumine.workspace.open("sample.js");

    bookmarks = (await lumine.packages.activatePackage("bookmarks")).mainModule;
    provider = bookmarks.bookmarksProvider;

    globalThis.attachToDOM(workspaceElement);
    editor = lumine.workspace.getActiveTextEditor();
    editorElement = lumine.views.getView(editor);
  });

  it("publishes the service the manifest declares", () => {
    const { providedServices } = require("../../package.json");

    assert.deepEqual(Object.keys(providedServices), ["bookmarks", "background-tips.provider"]);
    assert.equal(providedServices.bookmarks.versions["1.0.0"], "provideBookmarks");
    assert.equal(
      providedServices["background-tips.provider"].versions["1.0.0"],
      "provideBackgroundTips",
    );
    assert.equal(typeof bookmarks.provideBookmarks, "function");
    assert.equal(bookmarks.provideBookmarks(), provider);
  });

  it("reaches a consumer through the service hub", () => {
    let consumed;
    const subscription = lumine.packages.serviceHub.consume(
      "bookmarks",
      "^1.0.0",
      (service) => (consumed = service),
    );

    try {
      assert.equal(consumed, provider);
    } finally {
      subscription.dispose();
    }
  });

  it("reports an editor's bookmarks as live markers", () => {
    assert.deepEqual(provider.getBookmarksForEditor(editor), []);

    editor.setCursorBufferPosition([3, 4]);
    lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

    const markers = provider.getBookmarksForEditor(editor);
    assert.equal(markers.length, 1);
    assert.deepEqual(markers[0].getBufferRange().serialize(), [
      [3, 4],
      [3, 4],
    ]);
  });

  it("returns null, not undefined, for an editor it never attached to", () => {
    // A mini editor is not a pane item, so `observeTextEditors` never sees it.
    // This is the only case the contract's `null` describes.
    const mini = lumine.workspace.buildTextEditor({ mini: true });

    try {
      assert.equal(provider.getInstanceForEditor(mini), null);
      assert.equal(provider.getBookmarksForEditor(mini), null);
    } finally {
      mini.destroy();
    }
  });

  it("attaches exactly one instance to an editor opened after a deactivate cycle", async () => {
    const state = bookmarks.serializeSessionState();
    bookmarks.deactivate();
    bookmarks.restoreSessionState(state);
    bookmarks.activate();

    const reopened = await lumine.workspace.open("sample.coffee");
    const reopenedElement = lumine.views.getView(reopened);

    // A discarded observer subscription left a second instance over a second
    // marker layer, and the lookup answered with the stale, empty one.
    assert.equal(bookmarks.editorsBookmarks.filter((b) => b.editor === reopened).length, 1);

    reopened.setCursorBufferPosition([1, 0]);
    lumine.commands.dispatch(reopenedElement, "bookmarks:toggle-bookmark");
    assert.equal(provider.getBookmarksForEditor(reopened).length, 1);
  });
});
