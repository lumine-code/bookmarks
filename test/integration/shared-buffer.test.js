const { isDeepStrictEqual } = require("node:util");
const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

describe("Bookmarks in split editors", () => {
  let main, provider, editor, split, buffer, first, second;

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    main = (await lumine.packages.activatePackage("bookmarks")).mainModule;
    provider = main.provideBookmarks();
    editor = await lumine.workspace.open();
    editor.setText("bookmarked line\n".repeat(150));
    buffer = editor.getBuffer();
    first = provider.getInstanceForEditor(editor);
    split = editor.copy();
    const right = lumine.workspace.paneForItem(editor).splitRight({ items: [split] });
    right.activateItem(split, { activatePane: true });
    second = provider.getInstanceForEditor(split);
  });

  afterEach(async () => {
    await lumine.packages.deactivatePackage("bookmarks");
    editor.destroy();
    split.destroy();
  });

  it("batches all cursors and invalidations once while each split reports its own markers", (t) => {
    const leftChanged = t.mock.fn();
    const rightChanged = t.mock.fn();
    first.onDidChangeBookmarks(leftChanged);
    second.onDidChangeBookmarks(rightChanged);
    const layer = buffer.getMarkerLayer(first.markerLayer.id);
    const find = t.mock.method(layer, "findMarkers");
    const updated = t.mock.fn();
    const subscription = layer.onDidUpdate(updated);
    try {
      editor.setSelectedBufferRanges(
        Array.from({ length: 64 }, (_, index) => [
          [index * 2 + 1, 0],
          [index * 2 + 1, 0],
        ]),
      );
      first.toggleBookmark();
      assert.equal(updated.mock.callCount(), 1);
      assert.equal(leftChanged.mock.callCount(), 1);
      assert.equal(rightChanged.mock.callCount(), 1);
      const left = leftChanged.mock.calls.at(0).arguments[0];
      const right = rightChanged.mock.calls.at(0).arguments[0];
      assert.equal(left.length, 64);
      assert.equal(right.length, 64);
      assert.notEqual(left[0], right[0]);
      assert.equal(left[0], first.markerLayer.getMarker(right[0].id));
      assert.equal(right[0], second.markerLayer.getMarker(left[0].id));

      buffer.insert([0, 0], "prefix\n");
      assert.equal(left[0].getStartBufferPosition().row, 2);
      assert.equal(right[0].getStartBufferPosition().row, 2);
      assert.equal(leftChanged.mock.callCount(), 1);
      assert.equal(rightChanged.mock.callCount(), 1);
      buffer.delete([
        [0, 0],
        [140, 0],
      ]);
      assert.equal(leftChanged.mock.callCount(), 2);
      assert.equal(rightChanged.mock.callCount(), 2);
      assert.deepEqual(first.getAllBookmarks(), []);
      assert.deepEqual(second.getAllBookmarks(), []);
      assert.ok(
        !find.mock.calls.some((call) => isDeepStrictEqual(call.arguments, [{ valid: false }])),
      );
    } finally {
      subscription.dispose();
    }
  });

  it("publishes an equal-count replacement once and keeps the remaining split active", (t) => {
    editor.setCursorBufferPosition([1, 2]);
    first.toggleBookmark();
    const retired = t.mock.fn();
    const current = t.mock.fn();
    first.onDidChangeBookmarks(retired);
    second.onDidChangeBookmarks(current);
    split.setCursorBufferPosition([1, 0]);
    split.addCursorAtBufferPosition([4, 2]);
    second.toggleBookmark();
    assert.equal(retired.mock.callCount(), 1);
    assert.equal(current.mock.callCount(), 1);
    const state = main.serializeSessionState();
    assert.equal(state[editor.id].markerLayerId, state[split.id].markerLayerId);
    editor.destroy();
    assert.equal(provider.getInstanceForEditor(editor), null);
    first.clearBookmarks();
    assert.equal(second.getAllBookmarks()[0].getStartBufferPosition().row, 4);
    second.clearBookmarks();
    assert.equal(retired.mock.callCount(), 1);
    assert.equal(current.mock.callCount(), 2);
    assert.deepEqual(second.getAllBookmarks(), []);
  });

  it("reattaches the existing bookmarks when a retained buffer gets a new editor", () => {
    editor.setCursorBufferPosition([2, 0]);
    first.toggleBookmark();
    const id = first.markerLayer.id;
    buffer.retain();
    try {
      split.destroy();
      editor.destroy();
      assert.equal(buffer.isDestroyed(), false);
      assert.equal(provider.getInstanceForEditor(editor), null);
      assert.equal(provider.getInstanceForEditor(split), null);
      editor = lumine.workspace.buildTextEditor({ buffer });
      lumine.workspace.getCenter().getActivePane().activateItem(editor);
      const replacement = provider.getInstanceForEditor(editor);
      assert.equal(replacement.markerLayer.id, id);
      assert.equal(replacement.getAllBookmarks()[0].getStartBufferPosition().row, 2);
    } finally {
      buffer.release();
    }
  });

  it("prefers an inactive bookmarked tab in the invoking split without scanning unrelated items", async (t) => {
    editor.setCursorBufferPosition([3, 0]);
    first.toggleBookmark();
    const pane = lumine.workspace.paneForItem(split);
    const active = lumine.workspace.buildTextEditor();
    pane.activateItem(active, { activatePane: true });
    await lumine.commands.dispatch(active.getElement(), "bookmarks:view-all");
    const view = main.bookmarksView;
    const scan = t.mock.method(pane.getContainer(), "getPaneItems");
    const unrelated = main.bookmarksByEditor.get(active);
    const read = t.mock.method(unrelated.markerLayer, "getMarkers");
    await view.refresh();
    assert.equal(view.selectList.getItems().length, 1);
    assert.equal(view.selectList.getItems()[0].editor, split);
    assert.equal(scan.mock.callCount(), 0);
    assert.equal(read.mock.callCount(), 0);
  });

  it("shows a single row in the invoking split and refreshes it once per path or owner change", async (t) => {
    editor.setCursorBufferPosition([3, 0]);
    first.toggleBookmark();
    await lumine.commands.dispatch(split.getElement(), "bookmarks:view-all");
    const view = main.bookmarksView;
    const list = view.selectList;
    assert.equal(list.getItems().length, 1);
    const item = list.getItems()[0];
    assert.equal(item.editor, split);
    const id = list.getItemId(item);
    const refresh = t.mock.method(view, "refresh");
    buffer.setPath(path.join(lumine.getConfigDirPath(), "renamed-bookmarks.txt"));
    assert.equal(refresh.mock.callCount(), 1);
    await refresh.mock.calls.at(-1).result;
    assert.ok(list.getItems()[0].filterText.includes("renamed-bookmarks.txt:4"));
    split.destroy();
    assert.equal(refresh.mock.callCount(), 2);
    await refresh.mock.calls.at(-1).result;
    assert.equal(list.getItems().length, 1);
    assert.equal(list.getItems()[0].editor, editor);
    assert.equal(list.getItemId(list.getItems()[0]), id);
  });
});
