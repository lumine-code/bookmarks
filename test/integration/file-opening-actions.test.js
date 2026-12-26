const { describe, beforeEach, afterEach, it } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { CompositeDisposable } = require("lumine");

describe("bookmarks file opening actions", () => {
  let view, window, pane, leases;
  const filename = path.join(__dirname, "../fixtures", "sample.js");

  beforeEach(async () => {
    globalThis.attachToDOM(lumine.workspace.getElement());
    const { mainModule } = await lumine.packages.activatePackage("bookmarks");
    const editor = await lumine.workspace.open(filename, { opener: "text-editor" });
    editor.setCursorBufferPosition([1, 0]);
    lumine.commands.dispatch(editor.element, "bookmarks:toggle-bookmark");
    window = lumine.workspace.getMainWindow();
    pane = lumine.workspace.getActivePane().splitRight();
    pane.activate();
    leases = new CompositeDisposable();
    await lumine.commands.dispatch(lumine.workspace.getElement(), "bookmarks:view-all");
    view = mainModule.bookmarksView;
  });

  afterEach(async () => {
    leases.dispose();
    await view.selectListHost.destroy();
    await lumine.packages.deactivatePackage("bookmarks");
  });

  async function click(modifiers) {
    const done = new Promise((resolve) => {
      const lease = view.selectList.onDidFinishAction((result) => {
        lease.dispose();
        resolve(result);
      });
    });
    view.selectList
      .getElement()
      .querySelector('[role="option"]')
      .dispatchEvent(
        new MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          button: 0,
          ...modifiers,
        }),
      );
    return done;
  }

  it("passes the bookmarked position and captured pane to Launcher on Alt-click", async (t) => {
    await lumine.packages.deactivatePackage("launcher");
    const retired = t.mock.fn(async () => {});
    const choose = t.mock.fn(async () => {});
    leases.add(lumine.packages.serviceHub.provide("launcher", "1.0.0", { open: choose }));
    const retiredEdge = lumine.packages.serviceHub.provide("launcher", "1.0.0", { open: retired });
    retiredEdge.dispose();
    assert.equal((await click({ altKey: true })).status, "success");
    assert.equal(retired.mock.callCount(), 0);
    assert.deepEqual(
      choose.mock.calls.map((call) => call.arguments),
      [
        [
          {
            path: filename,
            initialLine: 1,
            initialColumn: 0,
            pane,
          },
        ],
      ],
    );
  });

  for (const modifiers of [{ shiftKey: true }, { ctrlKey: true, shiftKey: true }]) {
    it(`selects without opening for ${modifiers.ctrlKey ? "Ctrl+Shift" : "Shift"}-click`, async (t) => {
      const list = view.selectList;
      const selected = list.getItems()[0];
      await list.selectNone();
      const open = t.mock.method(lumine.workspace, "open");
      const action = t.mock.method(list, "runAction");
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        button: 0,
        ...modifiers,
      });
      list.getElement().querySelector('[role="option"]').dispatchEvent(event);
      await Promise.resolve();

      assert.equal(event.defaultPrevented, true);
      assert.equal(list.getSelectedItem(), selected);
      assert.equal(action.mock.callCount(), 0);
      assert.equal(open.mock.callCount(), 0);
      assert.equal(view.selectListHost.isVisible(), true);
    });
  }

  it("routes system gestures through a substitute service and drops retired providers", async (t) => {
    await lumine.packages.deactivatePackage("open-external");
    const workspaceOpen = t.mock.method(lumine.workspace, "open", () => {});
    const open = t.mock.fn(async () => "");
    const show = t.mock.fn(async () => "");
    const retired = t.mock.fn(async () => "");
    const serviceHub = lumine.packages.serviceHub;
    const edge = serviceHub.provide("open-external", "1.0.0", {
      openExternal: open,
      showInFolder: show,
    });
    leases.add(edge);
    const retiredEdge = serviceHub.provide("open-external", "1.0.0", {
      openExternal: retired,
      showInFolder: retired,
    });
    retiredEdge.dispose();

    assert.equal((await click({ ctrlKey: true, altKey: true })).status, "success");
    await view.show();
    assert.equal((await click({ altKey: true, shiftKey: true })).status, "success");
    assert.deepEqual(
      open.mock.calls.map((call) => call.arguments),
      [[filename]],
    );
    assert.deepEqual(
      show.mock.calls.map((call) => call.arguments),
      [[filename]],
    );
    assert.equal(retired.mock.callCount(), 0);

    edge.dispose();
    await view.show();
    await assert.rejects(view.selectList.runAction("bookmarks:open-selected-external"), {
      message: "The Open External service is not available.",
    });
    assert.deepEqual(
      open.mock.calls.map((call) => call.arguments),
      [[filename]],
    );
    assert.equal(workspaceOpen.mock.callCount(), 0);
  });

  it("keeps an unsaved bookmark's primary navigation and makes file alternatives unavailable", async () => {
    await view.selectListHost.destroy();
    const unsaved = await lumine.workspace.open();
    unsaved.setText("first\nsecond\n");
    const markers = unsaved.addMarkerLayer();
    markers.markBufferRange([
      [1, 0],
      [1, 1],
    ]);
    const BookmarksView = require("../../lib/bookmarks-view");
    view = new BookmarksView([{ editor: unsaved, markerLayer: markers }], window);
    await view.show();
    assert.equal(
      (await view.selectList.runAction("bookmarks:open-selected-with")).status,
      "unavailable",
    );
    assert.equal((await view.selectList.confirmSelection()).status, "success");
    assert.deepEqual(unsaved.getSelectedBufferRange().serialize(), [
      [1, 0],
      [1, 1],
    ]);
    markers.destroy();
  });

  it("resolves the shared alternatives in the query editor", () => {
    for (const [keystrokes, command] of [
      ["alt-enter", "bookmarks:open-selected-with"],
      ["ctrl-alt-enter", "bookmarks:open-selected-external"],
      ["alt-shift-enter", "bookmarks:show-selected-in-folder"],
    ])
      assert.equal(
        lumine.keymaps.findKeyBindings({
          target: view.selectList.getQueryEditor().getElement(),
          keystrokes,
        })[0]?.command,
        command,
      );
    for (const keystrokes of ["shift-enter", "ctrl-shift-enter"])
      assert.equal(
        lumine.keymaps
          .findKeyBindings({ target: view.selectList.getQueryEditor().getElement(), keystrokes })
          .some((binding) => binding.command.startsWith("bookmarks:")),
        false,
      );
  });
});
