const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Bookmarks", () => {
  let workspaceElement, editorElement, editor, bookmarks, provider;

  const bookmarkedRangesForEditor = (editor) => {
    const decorationsById = editor.decorationsStateForScreenRowRange(0, editor.getLastScreenRow());
    const decorations = Object.keys(decorationsById).map((key) => decorationsById[key]);
    return decorations
      .filter((decoration) => decoration.properties.class === "bookmarked")
      .filter((decoration) => decoration.properties.type === "line-number")
      .map((decoration) => decoration.screenRange.serialize());
  };

  const getBookmarkedLineNodes = (editorElement) =>
    editorElement.querySelectorAll(".line-number.bookmarked");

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

  it("offers editor bookmark operations only on non-mini editors", () => {
    assert.equal(lumine.commands.canDispatch(workspaceElement, "bookmarks:view-all"), true);
    assert.equal(lumine.commands.canDispatch(workspaceElement, "bookmarks:toggle-bookmark"), false);
    assert.equal(lumine.commands.canDispatch(editorElement, "bookmarks:toggle-bookmark"), true);
    const mini = lumine.workspace.buildTextEditor({ mini: true });
    workspaceElement.appendChild(mini.getElement());
    assert.equal(
      lumine.commands.canDispatch(mini.getElement(), "bookmarks:toggle-bookmark"),
      false,
    );
    mini.destroy();
    lumine.commands.dispatch(workspaceElement, "bookmarks:toggle-bookmark");
    assert.deepEqual(provider.getBookmarksForEditor(editor), []);
  });

  describe("toggling bookmarks", () => {
    describe("point marker bookmark", () => {
      it("creates a marker when toggled", () => {
        editor.setCursorBufferPosition([3, 10]);
        assert.deepEqual(bookmarkedRangesForEditor(editor), []);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.deepEqual(bookmarkedRangesForEditor(editor), [
          [
            [3, 10],
            [3, 10],
          ],
        ]);

        let marks = provider.getBookmarksForEditor(editor);
        assert.equal(marks.length, 1);
        assert.deepEqual(
          marks.map((m) => m.getScreenRange().serialize()),
          bookmarkedRangesForEditor(editor),
        );
      });

      it("removes marker when toggled", (t) => {
        let callback = t.mock.fn();

        let instance = provider.getInstanceForEditor(editor);
        instance.onDidChangeBookmarks(callback);

        editor.setCursorBufferPosition([3, 10]);
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);

        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 1);
        assert.equal(callback.mock.callCount(), 1);

        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);
        assert.equal(callback.mock.callCount(), 2);
      });

      it("does not shift the line number when the mark appears", () => {
        const numberLeftForRow = (row) => {
          const lineNumber = editorElement.querySelector(`.line-number[data-buffer-row="${row}"]`);
          const range = document.createRange();
          range.selectNode(lineNumber.firstChild);
          return range.getBoundingClientRect().left;
        };

        const numberLeft = numberLeftForRow(3);
        editor.setCursorBufferPosition([3, 10]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

        assert.equal(numberLeftForRow(3), numberLeft);
      });

      it("centers the mark vertically at different line heights", () => {
        editor.setCursorBufferPosition([3, 10]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        const row = editorElement.querySelector('.line-number[data-buffer-row="3"]');
        for (const height of [21, 32]) {
          row.style.height = `${height}px`;
          const mark = getComputedStyle(row, "::before");
          const offset = new DOMMatrixReadOnly(mark.transform).m42;
          const center = parseFloat(mark.top) + offset + parseFloat(mark.height) / 2;
          assert.ok(Math.abs(center - row.getBoundingClientRect().height / 2) < 0.5);
        }
      });
    });

    describe("multiple point marker bookmark", () => {
      it("creates multiple markers when toggled", () => {
        editor.setCursorBufferPosition([3, 10]);
        editor.addCursorAtBufferPosition([6, 11]);
        assert.deepEqual(bookmarkedRangesForEditor(editor), []);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.deepEqual(bookmarkedRangesForEditor(editor), [
          [
            [3, 10],
            [3, 10],
          ],
          [
            [6, 11],
            [6, 11],
          ],
        ]);
        let instance = provider.getInstanceForEditor(editor);
        assert.equal(instance.getAllBookmarks().length, 2);
      });

      it("removes multiple markers when toggled", () => {
        editor.setCursorBufferPosition([3, 10]);
        editor.addCursorAtBufferPosition([6, 11]);
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 2);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);
      });

      it("adds and removes multiple markers at the same time", () => {
        editor.setCursorBufferPosition([3, 10]);
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.deepEqual(bookmarkedRangesForEditor(editor), [
          [
            [3, 10],
            [3, 10],
          ],
        ]);

        editor.addCursorAtBufferPosition([6, 11]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.deepEqual(bookmarkedRangesForEditor(editor), [
          [
            [6, 11],
            [6, 11],
          ],
        ]);

        editor.addCursorAtBufferPosition([8, 8]);
        editor.addCursorAtBufferPosition([11, 8]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.deepEqual(bookmarkedRangesForEditor(editor), [
          [
            [3, 10],
            [3, 10],
          ],
          [
            [8, 8],
            [8, 8],
          ],
          [
            [11, 8],
            [11, 8],
          ],
        ]);

        // reset cursors, and try multiple cursors on same line but different ranges
        editor.setCursorBufferPosition([8, 40]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.deepEqual(bookmarkedRangesForEditor(editor), [
          [
            [3, 10],
            [3, 10],
          ],
          [
            [11, 8],
            [11, 8],
          ],
        ]);

        editor.addCursorAtBufferPosition([3, 0]);
        editor.addCursorAtBufferPosition([11, 0]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.deepEqual(bookmarkedRangesForEditor(editor), [
          [
            [8, 40],
            [8, 40],
          ],
        ]);

        editor.setCursorBufferPosition([8, 0]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);
      });
    });

    describe("single line range marker bookmark", () => {
      it("created a marker when toggled", () => {
        editor.setSelectedBufferRanges([
          [
            [3, 5],
            [3, 10],
          ],
        ]);
        assert.deepEqual(bookmarkedRangesForEditor(editor), []);

        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

        assert.deepEqual(bookmarkedRangesForEditor(editor), [
          [
            [3, 5],
            [3, 10],
          ],
        ]);
      });

      it("removes marker when toggled", () => {
        editor.setSelectedBufferRanges([
          [
            [3, 5],
            [3, 10],
          ],
        ]);
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);

        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 1);

        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);
      });
    });

    describe("multi line range marker bookmark", () => {
      it("created a marker when toggled", () => {
        editor.setSelectedBufferRanges([
          [
            [1, 5],
            [3, 10],
          ],
        ]);
        assert.deepEqual(bookmarkedRangesForEditor(editor), []);

        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

        assert.deepEqual(bookmarkedRangesForEditor(editor), [
          [
            [1, 5],
            [3, 10],
          ],
        ]);
      });

      it("removes marker when toggled", () => {
        editor.setSelectedBufferRanges([
          [
            [1, 5],
            [3, 10],
          ],
        ]);
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);

        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 1);

        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);
      });

      it("removes marker when toggled inside bookmark", () => {
        editor.setSelectedBufferRanges([
          [
            [1, 5],
            [3, 10],
          ],
        ]);
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);

        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 1);

        editor.setCursorBufferPosition([2, 2]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);
      });

      it("removes marker when toggled outside bookmark on start row", () => {
        editor.setSelectedBufferRanges([
          [
            [1, 5],
            [3, 10],
          ],
        ]);
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);

        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 1);

        editor.setCursorBufferPosition([1, 2]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);
      });

      it("removes marker when toggled outside bookmark on end row", () => {
        editor.setSelectedBufferRanges([
          [
            [1, 5],
            [3, 8],
          ],
        ]);
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);

        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 1);

        editor.setCursorBufferPosition([3, 10]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        assert.equal(bookmarkedRangesForEditor(editor).length, 0);
      });
    });

    it("toggles proper classes on proper gutter, line row and highlight on point bookmark", () => {
      editor.setCursorBufferPosition([3, 10]);
      assert.equal(getBookmarkedLineNodes(editorElement).length, 0);

      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      let lines = getBookmarkedLineNodes(editorElement);

      assert.equal(editorElement.querySelectorAll(".highlight.bookmarked").length, 0);
      assert.equal(editorElement.querySelectorAll(".line.bookmarked").length, 1);
      assert.equal(editorElement.querySelectorAll(".line-number.bookmarked").length, 1);
      assert.equal(lines[0].dataset.bufferRow, "3");

      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

      assert.equal(editorElement.querySelectorAll(".highlight.bookmarked").length, 0);
      assert.equal(editorElement.querySelectorAll(".line.bookmarked").length, 0);
      assert.equal(editorElement.querySelectorAll(".line-number.bookmarked").length, 0);
    });

    it("toggles proper classes on proper gutter, line row and highlight on range bookmark", () => {
      editor.setSelectedBufferRanges([
        [
          [3, 5],
          [3, 10],
        ],
      ]);
      assert.equal(editorElement.querySelectorAll(".bookmarked").length, 0);

      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      let lines = getBookmarkedLineNodes(editorElement);

      assert.equal(editorElement.querySelectorAll(".highlight.bookmarked").length, 1);
      assert.equal(editorElement.querySelectorAll(".line.bookmarked").length, 1);
      assert.equal(editorElement.querySelectorAll(".line-number.bookmarked").length, 1);
      assert.equal(lines[0].dataset.bufferRow, "3");

      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

      assert.equal(editorElement.querySelectorAll(".highlight.bookmarked").length, 0);
      assert.equal(editorElement.querySelectorAll(".line.bookmarked").length, 0);
      assert.equal(editorElement.querySelectorAll(".line-number.bookmarked").length, 0);
    });

    it("clears all bookmarks", (t) => {
      let callback = t.mock.fn();
      let instance = provider.getInstanceForEditor(editor);
      instance.onDidChangeBookmarks(callback);

      editor.setCursorBufferPosition([3, 10]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      assert.equal(callback.mock.callCount(), 1);

      editor.setCursorBufferPosition([5, 0]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      assert.equal(callback.mock.callCount(), 2);

      lumine.commands.dispatch(editorElement, "bookmarks:clear-bookmarks");
      assert.equal(getBookmarkedLineNodes(editorElement).length, 0);
      assert.equal(callback.mock.callCount(), 3);
    });
  });

  describe("when a bookmark is invalidated", () => {
    it("creates a marker when toggled", (t) => {
      let callback = t.mock.fn();
      let instance = provider.getInstanceForEditor(editor);
      instance.onDidChangeBookmarks(callback);
      editor.setCursorBufferPosition([3, 10]);
      assert.equal(bookmarkedRangesForEditor(editor).length, 0);

      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      assert.equal(bookmarkedRangesForEditor(editor).length, 1);
      assert.equal(callback.mock.callCount(), 1);

      editor.setText("");
      assert.equal(bookmarkedRangesForEditor(editor).length, 0);
      assert.equal(callback.mock.callCount(), 2);
    });
  });

  describe("when inserting text next to the bookmark", () => {
    beforeEach(() => {
      editor.setSelectedBufferRanges([
        [
          [3, 10],
          [3, 25],
        ],
      ]);
      assert.equal(bookmarkedRangesForEditor(editor).length, 0);

      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      assert.equal(bookmarkedRangesForEditor(editor).length, 1);
    });

    it("moves the bookmarked range forward when typing in the start", () => {
      editor.setCursorBufferPosition([3, 10]);
      editor.insertText("Hello");
      editor.setCursorBufferPosition([0, 0]);

      lumine.commands.dispatch(editorElement, "bookmarks:jump-to-next-bookmark");
      assert.deepEqual(editor.getLastCursor().getMarker().getBufferRange().serialize(), [
        [3, 15],
        [3, 30],
      ]);
    });

    it("doesnt extend the bookmarked range when typing in the end", () => {
      editor.setCursorBufferPosition([3, 25]);
      editor.insertText("Hello");
      editor.setCursorBufferPosition([0, 0]);

      lumine.commands.dispatch(editorElement, "bookmarks:jump-to-next-bookmark");
      assert.deepEqual(editor.getLastCursor().getMarker().getBufferRange().serialize(), [
        [3, 10],
        [3, 25],
      ]);
    });
  });
  describe("housekeeping", () => {
    it("does not accumulate subscriptions as bookmarks are toggled on and off", () => {
      const instance = provider.getInstanceForEditor(editor);
      const subscriptionCount = () => instance.disposables.disposables.size;
      const before = subscriptionCount();

      for (let cycle = 0; cycle < 25; cycle++) {
        editor.setCursorBufferPosition([3, 0]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      }

      // Each bookmark used to leave its invalidation subscription behind in the
      // editor-lifetime composite, so this grew by one per bookmark ever made.
      assert.deepEqual(instance.getAllBookmarks(), []);
      assert.equal(subscriptionCount(), before);
    });

    it("bookmarks a row that two cursors share", () => {
      editor.setCursorBufferPosition([3, 0]);
      editor.addCursorAtBufferPosition([3, 10]);

      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

      // The second cursor used to find what the first had just created and
      // destroy it, so a row two cursors shared could not be bookmarked.
      assert.equal(provider.getBookmarksForEditor(editor).length, 1);
    });

    it("emits did-change-bookmarks once per toggle however many cursors there are", (t) => {
      const callback = t.mock.fn();
      provider.getInstanceForEditor(editor).onDidChangeBookmarks(callback);

      editor.setCursorBufferPosition([1, 0]);
      editor.addCursorAtBufferPosition([4, 0]);
      editor.addCursorAtBufferPosition([7, 0]);
      lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");

      assert.equal(provider.getBookmarksForEditor(editor).length, 3);
      assert.equal(callback.mock.callCount(), 1);
    });

    it("emits did-change-bookmarks once for an edit that invalidates several", (t) => {
      for (const row of [3, 6, 9]) {
        editor.setCursorBufferPosition([row, 2]);
        lumine.commands.dispatch(editorElement, "bookmarks:toggle-bookmark");
      }
      const callback = t.mock.fn();
      provider.getInstanceForEditor(editor).onDidChangeBookmarks(callback);

      editor.getBuffer().delete([
        [2, 0],
        [11, 0],
      ]);

      assert.deepEqual(provider.getBookmarksForEditor(editor), []);
      assert.equal(callback.mock.callCount(), 1);
    });
  });
});
