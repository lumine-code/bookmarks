describe("Bookmark navigation presentation lifetime", () => {
  let view;

  afterEach(async () => {
    view?.destroy();
    await lumine.workspace.discardEditorWindows();
  });

  it("selects a bookmark in the focused window without native show or focus", async () => {
    const workspace = lumine.workspace;
    jasmine.attachToDOM(workspace.getElement());
    const editor = await workspace.open();
    editor.setText("one\ntwo\n");
    const marker = editor.markBufferRange([
      [1, 0],
      [1, 3],
    ]);
    const window = workspace.getMainWindow();
    spyOn(workspace, "getFocusedWindow").and.returnValue(window);
    const BookmarksView = require("../lib/bookmarks-view");
    view = new BookmarksView([], window);
    const show = spyOn(window, "show").and.resolveTo();
    const focus = spyOn(window, "focus").and.resolveTo();
    await view.openBookmark({ editor, marker });
    expect(show).not.toHaveBeenCalled();
    expect(focus).not.toHaveBeenCalled();
    expect(editor.getSelectedText()).toBe("two");
  });

  it("keeps the picker destination in its original window when its pane is detached", async () => {
    const workspace = lumine.workspace;
    jasmine.attachToDOM(workspace.getElement());
    const editor = await workspace.open(__filename, { opener: "text-editor" });
    const main = workspace.getMainWindow();
    const pane = workspace.paneForItem(editor).splitRight({ activate: true });
    pane.activateItem(workspace.buildTextEditor(), { activatePane: true });
    const marker = editor.markBufferRange([
      [0, 0],
      [0, 0],
    ]);
    const BookmarksView = require("../lib/bookmarks-view");
    view = new BookmarksView([], main);
    await view.show();
    expect(view.fileTarget({ editor, marker }).pane).toBe(pane);
    const extra = await workspace.detachPane(pane);
    try {
      expect(pane.getContainer().getWindow()).toBe(extra);
      expect(view.fileTarget({ editor, marker }).pane).toBe(
        main.getEditorContainer().getActivePane(),
      );
    } finally {
      await workspace.attachWindow(extra);
    }
  });

  for (const showGainsFocus of [false, true]) {
    it(`navigates to a bookmark in another window when show ${showGainsFocus ? "gains" : "preserves"} focus`, async () => {
      const workspace = lumine.workspace;
      jasmine.attachToDOM(workspace.getElement());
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
      const activeWindow = spyOn(workspace, "getFocusedWindow").and.returnValue(main);
      const BookmarksView = require("../lib/bookmarks-view");
      view = new BookmarksView([], main);
      const show = spyOn(extra, "show").and.callFake(async () => {
        if (showGainsFocus) activeWindow.and.returnValue(extra);
      });
      const focus = spyOn(extra, "focus").and.resolveTo();

      await view.openBookmark({ editor, marker });

      expect(show).toHaveBeenCalledTimes(1);
      expect(focus).toHaveBeenCalledTimes(showGainsFocus ? 0 : 1);
      expect(editor.getSelectedText()).toBe("two");
    });
  }

  for (const stage of ["show", "focus"]) {
    it(`cancels navigation if its editor moves while native ${stage} is pending`, async () => {
      jasmine.attachToDOM(lumine.workspace.getElement());
      const editor = await lumine.workspace.open();
      editor.setText("one\ntwo\n");
      editor.setCursorBufferPosition([0, 0]);
      const marker = editor.markBufferRange([
        [1, 0],
        [1, 3],
      ]);
      const main = lumine.workspace.getMainWindow();
      const extra = await lumine.workspace.openEditorWindow({ show: false });
      spyOn(lumine.workspace, "getFocusedWindow").and.returnValue(null);
      const BookmarksView = require("../lib/bookmarks-view");
      view = new BookmarksView([], main);
      let entered, release;
      const pending = new Promise((resolve) => (entered = resolve));
      const gate = new Promise((resolve) => (release = resolve));
      const focus = spyOn(main, "focus").and.resolveTo();
      const show = spyOn(main, "show").and.resolveTo();
      (stage === "show" ? show : focus).and.callFake(() => {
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
      expect(editor.getCursorBufferPosition().toArray()).toEqual([0, 0]);
      if (stage === "show") expect(focus).not.toHaveBeenCalled();
    });

    it(`leaves an unrelated window focused when native ${stage} finishes late`, async () => {
      const workspace = lumine.workspace;
      jasmine.attachToDOM(workspace.getElement());
      const editor = await workspace.open();
      editor.setText("one\ntwo\n");
      editor.setCursorBufferPosition([0, 0]);
      const marker = editor.markBufferRange([
        [1, 0],
        [1, 3],
      ]);
      const target = workspace.getMainWindow();
      const unrelated = await workspace.openEditorWindow({ show: false });
      const actualFocus = spyOn(workspace, "getFocusedWindow").and.returnValue(null);
      const BookmarksView = require("../lib/bookmarks-view");
      view = new BookmarksView([], target);
      const entered = Promise.withResolvers();
      const gate = Promise.withResolvers();
      const focus = spyOn(target, "focus").and.resolveTo();
      const show = spyOn(target, "show").and.resolveTo();
      (stage === "show" ? show : focus).and.callFake(() => {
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
        actualFocus.and.returnValue(unrelated);
      } finally {
        gate.resolve();
        await opening;
      }

      expect(editor.getCursorBufferPosition().toArray()).toEqual([0, 0]);
      if (stage === "show") expect(focus).not.toHaveBeenCalled();
    });
  }
});
