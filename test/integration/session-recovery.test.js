const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

describe("Bookmarks session recovery", () => {
  for (const isUnloading of [false, true]) {
    it(`preserves bookmark layers through repeated ${isUnloading ? "shutdown" : "autosave"} recovery`, async () => {
      const pack = await lumine.packages.activatePackage("bookmarks");
      globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
      const filePath = path.join(__dirname, "../fixtures", "sample.js");
      let editor = await lumine.workspace.open(filePath);
      editor.setText("first\nsecond\nthird\n");
      editor.setCursorBufferPosition([1, 0]);
      lumine.commands.dispatch(lumine.views.getView(editor), "bookmarks:toggle-bookmark");
      const provider = pack.mainModule.provideBookmarks();
      assert.equal(provider.getBookmarksForEditor(editor).length, 1);

      for (let cycle = 0; cycle < 3; cycle++) {
        const snapshot = JSON.parse(JSON.stringify(await lumine.captureState({ isUnloading })));
        const layerId = snapshot.documentStates.bookmarks[editor.id].markerLayerId;
        const buffer = snapshot.project.buffers.find((state) => state.id === editor.getBuffer().id);
        assert.notEqual(buffer.markerLayers[layerId], undefined);
        await lumine.deserialize(snapshot);
        editor = lumine.workspace
          .getTextEditors()
          .find((candidate) => candidate.getPath() === filePath);
        const markers = provider.getBookmarksForEditor(editor);
        assert.equal(markers.length, 1);
        assert.equal(markers[0]?.getStartBufferPosition().row, 1);
      }
    });
  }
});
