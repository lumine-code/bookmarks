const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Bookmarks serialization", () => {
  let workspaceElement, editorElement, editor, bookmarks;

  const bookmarkedRangesForEditor = (editor) => {
    const decorationsById = editor.decorationsStateForScreenRowRange(0, editor.getLastScreenRow());
    const decorations = Object.keys(decorationsById).map((key) => decorationsById[key]);
    return decorations
      .filter((decoration) => decoration.properties.class === "bookmarked")
      .filter((decoration) => decoration.properties.type === "line-number")
      .map((decoration) => decoration.screenRange.serialize());
  };

  beforeEach(async (t) => {
    t.mock.method(window, "setImmediate", (fn) => fn());
    workspaceElement = lumine.views.getView(lumine.workspace);

    await lumine.workspace.open("sample.js");

    bookmarks = (await lumine.packages.activatePackage("bookmarks")).mainModule;

    globalThis.attachToDOM(workspaceElement);
    editor = lumine.workspace.getActiveTextEditor();
    editorElement = lumine.views.getView(editor);
  });

  describe("serializing/deserializing bookmarks", () => {
    let editor2, editorElement2;

    beforeEach(async () => {
      editor2 = await lumine.workspace.open("sample.coffee");
      editorElement2 = lumine.views.getView(editor2);
    });

    it("restores bookmarks on all the previously open editors", () => {
      editor.setCursorScreenPosition([1, 2]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      editor2.setCursorScreenPosition([4, 5]);
      lumine.commands.dispatch(editorElement2, "bookmarks:toggle-bookmark");

      assert.deepEqual(bookmarkedRangesForEditor(editor), [
        [
          [1, 2],
          [1, 2],
        ],
      ]);
      assert.deepEqual(bookmarkedRangesForEditor(editor2), [
        [
          [4, 5],
          [4, 5],
        ],
      ]);

      const state = bookmarks.serializeSessionState();
      bookmarks.deactivate();
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      lumine.commands.dispatch(editorElement2, "bookmarks:toggle-bookmark");

      // toggling the bookmark has no effect when the package is deactivated.
      assert.deepEqual(bookmarkedRangesForEditor(editor), []);
      assert.deepEqual(bookmarkedRangesForEditor(editor2), []);

      bookmarks.restoreSessionState(state);
      bookmarks.activate();

      assert.deepEqual(bookmarkedRangesForEditor(editor), [
        [
          [1, 2],
          [1, 2],
        ],
      ]);
      assert.deepEqual(bookmarkedRangesForEditor(editor2), [
        [
          [4, 5],
          [4, 5],
        ],
      ]);

      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      lumine.commands.dispatch(editorElement2, "bookmarks:toggle-bookmark");

      assert.deepEqual(bookmarkedRangesForEditor(editor), []);
      assert.deepEqual(bookmarkedRangesForEditor(editor2), []);
    });

    it("uses each serialized entry once", () => {
      editor.setCursorBufferPosition([1, 2]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

      const state = bookmarks.serializeSessionState();
      assert.notEqual(state[editor.id], undefined);

      bookmarks.deactivate();
      bookmarks.restoreSessionState(state);
      bookmarks.activate();

      // Otherwise a later editor landing on the same id adopts an entry meant
      // for an editor that is gone.
      assert.equal(bookmarks.restoredBookmarksByEditorId[editor.id], undefined);
      assert.notEqual(state[editor.id], undefined);
    });
  });

  // The package persists a marker layer id and lets the markers themselves ride
  // the buffer's serialized state, which only happens because the layer is
  // marked persistent. Nothing else in the suite would notice if it were not.
  describe("crossing the buffer's serialization boundary", () => {
    let layerId;

    beforeEach(() => {
      editor.setCursorBufferPosition([2, 4]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      layerId = bookmarks.serializeSessionState()[editor.id].markerLayerId;
    });

    it("writes the bookmark marker layer into the buffer's serialized state", () => {
      const state = editor.getBuffer().serialize();

      assert.notEqual(state.markerLayers[layerId], undefined);
      assert.equal(Object.keys(state.markerLayers[layerId].markersById).length, 1);
    });

    it("restores the bookmark's range and validity through a buffer round trip", async () => {
      const TextBuffer = editor.getBuffer().constructor;
      const markerId = bookmarks.bookmarksProvider.getBookmarksForEditor(editor)[0].id;

      const restored = await TextBuffer.deserialize(editor.getBuffer().serialize());
      try {
        const marker = restored.getMarkerLayer(layerId).getMarker(markerId);

        assert.deepEqual(marker.getRange().serialize(), [
          [2, 4],
          [2, 4],
        ]);
        assert.equal(marker.isValid(), true);
      } finally {
        restored.destroy();
      }
    });
  });

  describe("bookmarks restored from a previous session", () => {
    const restore = () => {
      const state = bookmarks.serializeSessionState();
      bookmarks.deactivate();
      return state;
    };

    it("destroys a restored bookmark that a later edit invalidates", () => {
      editor.setText("a\nb\nc\nd\ne\nf\ng\nh\n");
      editor.setCursorBufferPosition([3, 0]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

      bookmarks.restoreSessionState(restore());
      bookmarks.activate();
      assert.equal(bookmarks.bookmarksProvider.getBookmarksForEditor(editor).length, 1);

      editor.getBuffer().delete([
        [2, 0],
        [5, 0],
      ]);

      // A restored marker used to keep no invalidation handler at all, so this
      // left one the gutter stops drawing and every count still reports.
      assert.deepEqual(bookmarks.bookmarksProvider.getBookmarksForEditor(editor), []);
      assert.deepEqual(bookmarkedRangesForEditor(editor), []);
    });

    it("drops a bookmark that was already invalid when the layer was restored", () => {
      editor.setText("a\nb\nc\nd\ne\nf\ng\nh\n");
      editor.setCursorBufferPosition([3, 0]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

      const state = restore();
      // With the package down, so nothing reacts to the invalidation. This is
      // the state a session saved before the fix comes back in.
      editor.getBuffer().delete([
        [2, 0],
        [5, 0],
      ]);
      bookmarks.restoreSessionState(state);
      bookmarks.activate();

      assert.deepEqual(bookmarks.bookmarksProvider.getBookmarksForEditor(editor), []);
      assert.deepEqual(bookmarkedRangesForEditor(editor), []);
    });
  });
});
