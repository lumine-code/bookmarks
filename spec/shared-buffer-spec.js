const path = require("node:path");

describe("Bookmarks in split editors", () => {
  let main, provider, editor, split, buffer, first, second;

  beforeEach(async () => {
    jasmine.useRealClock();
    jasmine.attachToDOM(lumine.workspace.getElement());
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

  it("batches all cursors and invalidations once while each split reports its own markers", () => {
    const leftChanged = jasmine.createSpy("left bookmarks");
    const rightChanged = jasmine.createSpy("right bookmarks");
    first.onDidChangeBookmarks(leftChanged);
    second.onDidChangeBookmarks(rightChanged);
    const layer = buffer.getMarkerLayer(first.markerLayer.id);
    const find = spyOn(layer, "findMarkers").and.callThrough();
    const updated = jasmine.createSpy("layer update");
    const subscription = layer.onDidUpdate(updated);
    try {
      editor.setSelectedBufferRanges(
        Array.from({ length: 64 }, (_, index) => [
          [index * 2 + 1, 0],
          [index * 2 + 1, 0],
        ]),
      );
      first.toggleBookmark();
      expect(updated).toHaveBeenCalledTimes(1);
      expect(leftChanged).toHaveBeenCalledTimes(1);
      expect(rightChanged).toHaveBeenCalledTimes(1);
      const left = leftChanged.calls.first().args[0];
      const right = rightChanged.calls.first().args[0];
      expect(left).toHaveSize(64);
      expect(right).toHaveSize(64);
      expect(left[0]).not.toBe(right[0]);
      expect(left[0]).toBe(first.markerLayer.getMarker(right[0].id));
      expect(right[0]).toBe(second.markerLayer.getMarker(left[0].id));

      buffer.insert([0, 0], "prefix\n");
      expect(left[0].getStartBufferPosition().row).toBe(2);
      expect(right[0].getStartBufferPosition().row).toBe(2);
      expect(leftChanged).toHaveBeenCalledTimes(1);
      expect(rightChanged).toHaveBeenCalledTimes(1);
      buffer.delete([
        [0, 0],
        [140, 0],
      ]);
      expect(leftChanged).toHaveBeenCalledTimes(2);
      expect(rightChanged).toHaveBeenCalledTimes(2);
      expect(first.getAllBookmarks()).toEqual([]);
      expect(second.getAllBookmarks()).toEqual([]);
      expect(find).not.toHaveBeenCalledWith({ valid: false });
    } finally {
      subscription.dispose();
    }
  });

  it("publishes an equal-count replacement once and keeps the remaining split active", () => {
    editor.setCursorBufferPosition([1, 2]);
    first.toggleBookmark();
    const retired = jasmine.createSpy("retired editor");
    const current = jasmine.createSpy("remaining editor");
    first.onDidChangeBookmarks(retired);
    second.onDidChangeBookmarks(current);
    split.setCursorBufferPosition([1, 0]);
    split.addCursorAtBufferPosition([4, 2]);
    second.toggleBookmark();
    expect(retired).toHaveBeenCalledTimes(1);
    expect(current).toHaveBeenCalledTimes(1);
    const state = main.serializeSessionState();
    expect(state[editor.id].markerLayerId).toBe(state[split.id].markerLayerId);
    editor.destroy();
    expect(provider.getInstanceForEditor(editor)).toBeNull();
    first.clearBookmarks();
    expect(second.getAllBookmarks()[0].getStartBufferPosition().row).toBe(4);
    second.clearBookmarks();
    expect(retired).toHaveBeenCalledTimes(1);
    expect(current).toHaveBeenCalledTimes(2);
    expect(second.getAllBookmarks()).toEqual([]);
  });

  it("reattaches the existing bookmarks when a retained buffer gets a new editor", () => {
    editor.setCursorBufferPosition([2, 0]);
    first.toggleBookmark();
    const id = first.markerLayer.id;
    buffer.retain();
    try {
      split.destroy();
      editor.destroy();
      expect(buffer.isDestroyed()).toBeFalse();
      expect(provider.getInstanceForEditor(editor)).toBeNull();
      expect(provider.getInstanceForEditor(split)).toBeNull();
      editor = lumine.workspace.buildTextEditor({ buffer });
      lumine.workspace.getCenter().getActivePane().activateItem(editor);
      const replacement = provider.getInstanceForEditor(editor);
      expect(replacement.markerLayer.id).toBe(id);
      expect(replacement.getAllBookmarks()[0].getStartBufferPosition().row).toBe(2);
    } finally {
      buffer.release();
    }
  });

  it("prefers an inactive bookmarked tab in the invoking split without scanning unrelated items", async () => {
    editor.setCursorBufferPosition([3, 0]);
    first.toggleBookmark();
    const pane = lumine.workspace.paneForItem(split);
    const active = lumine.workspace.buildTextEditor();
    pane.activateItem(active, { activatePane: true });
    await lumine.commands.dispatch(active.getElement(), "bookmarks:view-all");
    const view = main.bookmarksView;
    const scan = spyOn(pane.getContainer(), "getPaneItems").and.callThrough();
    const unrelated = main.bookmarksByEditor.get(active);
    const read = spyOn(unrelated.markerLayer, "getMarkers").and.callThrough();
    await view.refresh();
    expect(view.selectList.getItems()).toHaveSize(1);
    expect(view.selectList.getItems()[0].editor).toBe(split);
    expect(scan).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it("shows a single row in the invoking split and refreshes it once per path or owner change", async () => {
    editor.setCursorBufferPosition([3, 0]);
    first.toggleBookmark();
    await lumine.commands.dispatch(split.getElement(), "bookmarks:view-all");
    const view = main.bookmarksView;
    const list = view.selectList;
    expect(list.getItems()).toHaveSize(1);
    const item = list.getItems()[0];
    expect(item.editor).toBe(split);
    const id = list.getItemId(item);
    const refresh = spyOn(view, "refresh").and.callThrough();
    buffer.setPath(path.join(lumine.getConfigDirPath(), "renamed-bookmarks.txt"));
    expect(refresh).toHaveBeenCalledTimes(1);
    await refresh.calls.mostRecent().returnValue;
    expect(list.getItems()[0].filterText).toContain("renamed-bookmarks.txt:4");
    split.destroy();
    expect(refresh).toHaveBeenCalledTimes(2);
    await refresh.calls.mostRecent().returnValue;
    expect(list.getItems()).toHaveSize(1);
    expect(list.getItems()[0].editor).toBe(editor);
    expect(list.getItemId(list.getItems()[0])).toBe(id);
  });
});
