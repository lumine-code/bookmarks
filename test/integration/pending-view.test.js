const { describe, beforeEach, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Bookmarks pending browser display", () => {
  let main, view;

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.views.getView(lumine.workspace));
    const editor = await lumine.workspace.open();
    editor.setText("a bookmark\nanother line\n");
    main = (await lumine.packages.activatePackage("bookmarks")).mainModule;
    main.bookmarksByEditor.get(editor).toggleBookmark();
    await lumine.commands.dispatch(lumine.workspace.getElement(), "bookmarks:view-all");
    view = main.bookmarksView;
    view.hide();
  });

  it("does not reopen a hidden browser after item publication finishes", async (t) => {
    const gate = Promise.withResolvers();
    t.mock.method(view.selectList, "setItems", () => gate.promise);
    const show = t.mock.method(view.selectListHost, "show", () => {});
    const showing = view.show();
    view.hide();
    gate.resolve();
    await showing;
    assert.equal(show.mock.callCount(), 0);
  });

  it("does not show a destroyed browser when pending item publication finishes", async (t) => {
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    const publish = view.selectList.setItems.bind(view.selectList);
    let published = false;
    t.mock.method(view.selectList, "setItems", async (items) => {
      await publish(items);
      published = true;
      await gate;
    });
    const show = t.mock.method(view.selectListHost, "show");
    const showing = view.show();
    await conditionPromise(() => published, "bookmark items published");
    await lumine.packages.deactivatePackage("bookmarks");
    const current = await lumine.packages.activatePackage("bookmarks");
    assert.equal(current.mainModule.bookmarksView, null);

    release();
    await assert.doesNotReject(showing);

    assert.equal(show.mock.callCount(), 0);
    assert.equal(current.mainModule.bookmarksView, null);
  });
});
