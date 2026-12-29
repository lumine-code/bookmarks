const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

describe("Bookmarks view", () => {
  let workspaceElement, editorElement, editor;

  function nextAction(list) {
    return new Promise((resolve) => {
      const subscription = list.onDidFinishAction((event) => {
        subscription.dispose();
        resolve(event);
      });
    });
  }

  beforeEach(async (t) => {
    t.mock.method(window, "setImmediate", (fn) => fn());
    workspaceElement = lumine.views.getView(lumine.workspace);

    await lumine.workspace.open("sample.js");

    await lumine.packages.activatePackage("bookmarks");

    globalThis.attachToDOM(workspaceElement);
    editor = lumine.workspace.getActiveTextEditor();
    editorElement = lumine.views.getView(editor);
  });

  describe("browsing bookmarks", () => {
    it("orders documents with the sorting service while keeping lines in buffer order", async (t) => {
      editor.setCursorBufferPosition([4]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      editor.setCursorBufferPosition([0]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      const other = await lumine.workspace.open("other.js");
      lumine.commands.dispatch(other.getElement(), "bookmarks:toggle-bookmark");
      const lease = lumine.packages.serviceHub.provide("tree-view.sorting", "1.1.0", {
        onDidChange: () => ({ dispose() {} }),
        sortProjectPaths: async (items, { getPath }) => {
          assert.deepEqual(items.map(getPath), [editor.getPath(), other.getPath()]);
          return items.toReversed();
        },
      });
      t.after(() => lease.dispose());
      await lumine.commands.dispatch(workspaceElement, "bookmarks:view-all");
      const list = workspaceElement.querySelector(".bookmarks-view lumine-input-dialog").getModel();
      assert.deepEqual(
        list.getItems().map((item) => item.primary),
        ["other.js:1", "sample.js:1", "sample.js:5"],
      );
    });

    it("displays a select list of all bookmarks", async () => {
      editor.setCursorBufferPosition([0]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      editor.setCursorBufferPosition([2]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      editor.setCursorBufferPosition([4]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

      await lumine.commands.dispatch(workspaceElement, "bookmarks:view-all");

      const bookmarkNodes = workspaceElement.querySelectorAll(".bookmark");
      assert.equal(bookmarkNodes.length, 3);
      const list = workspaceElement.querySelector(".bookmarks-view lumine-input-dialog").getModel();
      assert.equal(
        list
          .getActions()
          .some(
            (action) =>
              action.command === "bookmarks:open-bookmark" &&
              action.context === "item" &&
              action.primary === true &&
              action.disposition === "close",
          ),
        true,
      );
      assert.equal(new Set(list.getItems().map((item) => list.getItemId(item))).size, 3);
      assert.equal(bookmarkNodes[0].querySelector(".primary-line").textContent, "sample.js:1");
      assert.equal(
        bookmarkNodes[0].querySelector(".secondary-line").textContent,
        "var quicksort = function () {",
      );
      assert.ok(bookmarkNodes[0].querySelector(".secondary-line").classList.contains("line-text"));
      assert.equal(bookmarkNodes[1].querySelector(".primary-line").textContent, "sample.js:3");
      assert.equal(
        bookmarkNodes[1].querySelector(".secondary-line").textContent,
        "if (items.length <= 1) return items;",
      );
      assert.equal(bookmarkNodes[2].querySelector(".primary-line").textContent, "sample.js:5");
      assert.equal(
        bookmarkNodes[2].querySelector(".secondary-line").textContent,
        "while(items.length > 0) {",
      );
    });

    describe("when a bookmark is selected", () => {
      let editor2;

      beforeEach(async () => {
        editor2 = await lumine.workspace.open("sample.coffee");
      });

      it("sets the cursor to the location of the bookmark and activates the right editor", async (t) => {
        editor.setCursorBufferPosition([8]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        editor.setCursorBufferPosition([0]);

        lumine.workspace.paneForItem(editor2).activateItem(editor2);
        await lumine.commands.dispatch(workspaceElement, "bookmarks:view-all");

        const bookmarkElement = workspaceElement.querySelector(".bookmarks-view .bookmark");
        const list = bookmarkElement.closest("lumine-input-dialog").getModel();

        const open = t.mock.method(lumine.workspace, "open");
        const action = nextAction(list);
        lumine.commands.dispatch(bookmarkElement, "core:confirm");
        assert.equal((await action).status, "success");

        assert.deepEqual(lumine.workspace.getActiveTextEditor(), editor);
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [8, 0]);
        assert.equal(open.mock.callCount(), 1);
        const [opened, options] = open.mock.calls.at(-1).arguments;
        assert.equal(opened, editor);
        assert.equal(options.searchAllPanes, true);
        assert.equal(typeof options.signal?.aborted, "boolean");
      });

      it("searches for the bookmark among all panes and editors", async () => {
        editor.setCursorBufferPosition([8]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        editor.setCursorBufferPosition([0]);

        lumine.workspace.paneForItem(editor2).activateItem(editor2);
        const pane1 = lumine.workspace.getActivePane();
        pane1.splitRight();
        assert.notDeepEqual(lumine.workspace.getActivePane(), pane1);

        await lumine.commands.dispatch(workspaceElement, "bookmarks:view-all");

        const bookmarkElement = workspaceElement.querySelector(".bookmarks-view .bookmark");
        const list = bookmarkElement.closest("lumine-input-dialog").getModel();

        const action = nextAction(list);
        lumine.commands.dispatch(bookmarkElement, "core:confirm");
        assert.equal((await action).status, "success");

        assert.deepEqual(lumine.workspace.getActiveTextEditor(), editor);
        assert.deepEqual(editor.getCursorBufferPosition().toArray(), [8, 0]);
      });
    });
  });
  describe("filtering the bookmark list", () => {
    beforeEach(async () => {
      editor.setCursorBufferPosition([2, 0]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      editor.setCursorBufferPosition([6, 0]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      await lumine.commands.dispatch(workspaceElement, "bookmarks:view-all");
    });

    it("filters on the line number the row shows", async () => {
      const list = workspaceElement.querySelector(".bookmarks-view lumine-input-dialog");
      assert.equal(list.querySelectorAll(".bookmark").length, 2);
      assert.equal(list.querySelector(".primary-line").textContent, "sample.js:3");

      // The filter carried the zero-based row while the row rendered the
      // one-based one, so the number a user reads matched nothing.
      await list.getModel().setQuery("sample.js:3");
      await lumine.views.getNextUpdatePromise();

      assert.equal(list.querySelectorAll(".bookmark").length, 1);
    });

    it("keeps directory digits out of the line number and still searches paths and previews", async (t) => {
      const view = lumine.packages.getActivePackage("bookmarks").mainModule.bookmarksView;
      const refresh = t.mock.method(view, "refresh");
      const directory = globalThis.createTempDirectory("chapter-3-");
      const file = path.join(directory, "sample.js");
      editor.getBuffer().setPath(file);
      await refresh.mock.calls.at(-1).result;

      const list = view.selectList;
      const labels = async (query) => {
        await list.setQuery(query);
        await lumine.views.getNextUpdatePromise();
        return Array.from(
          list.getElement().querySelectorAll(".primary-line"),
          (row) => row.textContent,
        );
      };
      assert.deepEqual(await labels("sample.js:3"), ["sample.js:3"]);
      assert.deepEqual(await labels(file + ":7"), ["sample.js:7"]);
      assert.deepEqual((await labels("chapter-3")).sort(), ["sample.js:3", "sample.js:7"]);
      assert.deepEqual(await labels("right.push"), ["sample.js:7"]);
    });

    it("declines a destroyed bookmarked editor without closing the list", async () => {
      const list = workspaceElement.querySelector(".bookmarks-view lumine-input-dialog");
      // The list is built when it opens, so its editor can be gone by the
      // time a row is confirmed. Confirming used to dereference the pane the
      // workspace no longer has for it.
      editor.destroy();

      assert.equal((await list.getModel().confirmSelection()).status, "disabled");

      assert.equal(
        lumine.workspace.getModalPanels().some((panel) => panel.isVisible()),
        true,
      );
      assert.equal(lumine.workspace.getActivePaneItem(), undefined);
    });
  });
});
