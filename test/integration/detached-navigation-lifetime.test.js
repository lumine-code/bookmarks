const { describe, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Bookmark navigation presentation lifetime", () => {
  let view;

  afterEach(async () => {
    view?.destroy();
    await lumine.workspace.discardEditorWindows();
  });

  it("selects a bookmark in the focused window without native show or focus", async (t) => {
    const workspace = lumine.workspace;
    globalThis.attachToDOM(workspace.getElement());
    const editor = await workspace.open();
    editor.setText("one\ntwo\n");
    const marker = editor.markBufferRange([
      [1, 0],
      [1, 3],
    ]);
    const window = workspace.getMainWindow();
    t.mock.method(workspace, "getFocusedWindow", () => window);
    const BookmarksView = require("../../lib/bookmarks-view");
    view = new BookmarksView([], window);
    const show = t.mock.method(window, "show", async () => {});
    const focus = t.mock.method(window, "focus", async () => {});
    await view.openBookmark({ editor, marker });
    assert.equal(show.mock.callCount(), 0);
    assert.equal(focus.mock.callCount(), 0);
    assert.equal(editor.getSelectedText(), "two");
  });

  it("keeps the picker destination in its original window when its pane is detached", async () => {
    const workspace = lumine.workspace;
    globalThis.attachToDOM(workspace.getElement());
    const editor = await workspace.open(__filename, { opener: "text-editor" });
    const main = workspace.getMainWindow();
    const pane = workspace.paneForItem(editor).splitRight({ activate: true });
    pane.activateItem(workspace.buildTextEditor(), { activatePane: true });
    const marker = editor.markBufferRange([
      [0, 0],
      [0, 0],
    ]);
    const BookmarksView = require("../../lib/bookmarks-view");
    view = new BookmarksView([], main);
    await view.show();
    assert.equal(view.fileTarget({ editor, marker }).pane, pane);
    const extra = await workspace.detachPane(pane);
    try {
      assert.equal(pane.getContainer().getWindow(), extra);
      assert.equal(
        view.fileTarget({ editor, marker }).pane,
        main.getEditorContainer().getActivePane(),
      );
    } finally {
      await workspace.attachWindow(extra);
    }
  });

  for (const showGainsFocus of [false, true]) {
    it(`navigates to a bookmark in another window when show ${showGainsFocus ? "gains" : "preserves"} focus`, async (t) => {
      const workspace = lumine.workspace;
      globalThis.attachToDOM(workspace.getElement());
      const editor = await workspace.open();
      editor.setText("one\ntwo\n");
      const marker = editor.markBufferRange([
        [1, 0],
        [1, 3],
      ]);
      const main = workspace.getMainWindow();
      const extra = await workspace.openEditorWindow({ show: false });
      await workspace.movePaneItem(editor, {
        targetPane: extra.getEditorContainer().getActivePane(),
      });
      const activeWindow = t.mock.method(workspace, "getFocusedWindow", () => main);
      const BookmarksView = require("../../lib/bookmarks-view");
      view = new BookmarksView([], main);
      const show = t.mock.method(extra, "show", async () => {
        if (showGainsFocus) activeWindow.mock.mockImplementation(() => extra);
      });
      const focus = t.mock.method(extra, "focus", async () => {});

      await view.openBookmark({ editor, marker });

      assert.equal(show.mock.callCount(), 1);
      assert.equal(focus.mock.callCount(), showGainsFocus ? 0 : 1);
      assert.equal(editor.getSelectedText(), "two");
    });
  }

  for (const stage of ["show", "focus"]) {
    it(`cancels navigation if its editor moves while native ${stage} is pending`, async (t) => {
      globalThis.attachToDOM(lumine.workspace.getElement());
      const editor = await lumine.workspace.open();
      editor.setText("one\ntwo\n");
      editor.setCursorBufferPosition([0, 0]);
      const marker = editor.markBufferRange([
        [1, 0],
        [1, 3],
      ]);
      const main = lumine.workspace.getMainWindow();
      const extra = await lumine.workspace.openEditorWindow({ show: false });
      t.mock.method(lumine.workspace, "getFocusedWindow", () => null);
      const BookmarksView = require("../../lib/bookmarks-view");
      view = new BookmarksView([], main);
      let entered, release;
      const pending = new Promise((resolve) => (entered = resolve));
      const gate = new Promise((resolve) => (release = resolve));
      const focus = t.mock.method(main, "focus", async () => {});
      const show = t.mock.method(main, "show", async () => {});
      (stage === "show" ? show : focus).mock.mockImplementation(() => {
        entered();
        return gate;
      });
      const opening = view.openBookmark({ editor, marker });
      await pending;
      await lumine.workspace.movePaneItem(editor, {
        targetPane: extra.getEditorContainer().getActivePane(),
      });
      release();
      await opening;
      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 0]);
      if (stage === "show") assert.equal(focus.mock.callCount(), 0);
    });

    it(`leaves an unrelated window focused when native ${stage} finishes late`, async (t) => {
      const workspace = lumine.workspace;
      globalThis.attachToDOM(workspace.getElement());
      const editor = await workspace.open();
      editor.setText("one\ntwo\n");
      editor.setCursorBufferPosition([0, 0]);
      const marker = editor.markBufferRange([
        [1, 0],
        [1, 3],
      ]);
      const target = workspace.getMainWindow();
      const unrelated = await workspace.openEditorWindow({ show: false });
      const actualFocus = t.mock.method(workspace, "getFocusedWindow", () => null);
      const BookmarksView = require("../../lib/bookmarks-view");
      view = new BookmarksView([], target);
      const entered = Promise.withResolvers();
      const gate = Promise.withResolvers();
      const focus = t.mock.method(target, "focus", async () => {});
      const show = t.mock.method(target, "show", async () => {});
      (stage === "show" ? show : focus).mock.mockImplementation(() => {
        entered.resolve();
        return gate.promise;
      });

      const opening = view.openBookmark({ editor, marker });
      try {
        await Promise.race([
          entered.promise,
          opening.then(() => {
            throw new Error(`Bookmark navigation finished before native ${stage}`);
          }),
        ]);
        actualFocus.mock.mockImplementation(() => unrelated);
      } finally {
        gate.resolve();
        await opening;
      }

      assert.deepEqual(editor.getCursorBufferPosition().toArray(), [0, 0]);
      if (stage === "show") assert.equal(focus.mock.callCount(), 0);
    });
  }
});
