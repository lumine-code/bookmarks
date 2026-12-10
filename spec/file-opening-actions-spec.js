const path = require("path");
const { CompositeDisposable } = require("lumine");

describe("bookmarks file opening actions", () => {
  let view, window, pane, leases;
  const filename = path.join(__dirname, "fixtures", "sample.js");

  beforeEach(async () => {
    jasmine.useRealClock();
    jasmine.attachToDOM(lumine.workspace.getElement());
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

  it("passes the bookmarked position and captured pane to Launcher on Alt-click", async () => {
    await lumine.packages.deactivatePackage("launcher");
    const retired = jasmine.createSpy("retired launcher").and.resolveTo();
    const choose = jasmine.createSpy("choose opener").and.resolveTo();
    leases.add(lumine.packages.serviceHub.provide("launcher", "1.0.0", { open: choose }));
    const retiredEdge = lumine.packages.serviceHub.provide("launcher", "1.0.0", { open: retired });
    retiredEdge.dispose();
    expect((await click({ altKey: true })).status).toBe("success");
    expect(retired).not.toHaveBeenCalled();
    expect(choose).toHaveBeenCalledOnceWith({
      path: filename,
      initialLine: 1,
      initialColumn: 0,
      pane,
    });
  });

  for (const modifiers of [{ shiftKey: true }, { ctrlKey: true, shiftKey: true }]) {
    it(`selects without opening for ${modifiers.ctrlKey ? "Ctrl+Shift" : "Shift"}-click`, async () => {
      const list = view.selectList;
      const selected = list.getItems()[0];
      await list.selectNone();
      const open = spyOn(lumine.workspace, "open").and.callThrough();
      const action = spyOn(list, "runAction").and.callThrough();
      const event = new MouseEvent("click", {
        bubbles: true,
        cancelable: true,
        button: 0,
        ...modifiers,
      });
      list.getElement().querySelector('[role="option"]').dispatchEvent(event);
      await Promise.resolve();

      expect(event.defaultPrevented).toBe(true);
      expect(list.getSelectedItem()).toBe(selected);
      expect(action).not.toHaveBeenCalled();
      expect(open).not.toHaveBeenCalled();
      expect(view.selectListHost.isVisible()).toBe(true);
    });
  }

  it("routes system gestures through a substitute service and drops retired providers", async () => {
    await lumine.packages.deactivatePackage("open-external");
    const workspaceOpen = spyOn(lumine.workspace, "open");
    const open = jasmine.createSpy("open externally").and.resolveTo("");
    const show = jasmine.createSpy("show in folder").and.resolveTo("");
    const retired = jasmine.createSpy("retired provider").and.resolveTo("");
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

    expect((await click({ ctrlKey: true, altKey: true })).status).toBe("success");
    await view.show();
    expect((await click({ altKey: true, shiftKey: true })).status).toBe("success");
    expect(open).toHaveBeenCalledOnceWith(filename);
    expect(show).toHaveBeenCalledOnceWith(filename);
    expect(retired).not.toHaveBeenCalled();

    edge.dispose();
    await view.show();
    await expectAsync(
      view.selectList.runAction("bookmarks:open-selected-external"),
    ).toBeRejectedWithError("The Open External service is not available.");
    expect(open).toHaveBeenCalledOnceWith(filename);
    expect(workspaceOpen).not.toHaveBeenCalled();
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
    const BookmarksView = require("../lib/bookmarks-view");
    view = new BookmarksView([{ editor: unsaved, markerLayer: markers }], window);
    await view.show();
    expect((await view.selectList.runAction("bookmarks:open-selected-with")).status).toBe(
      "unavailable",
    );
    expect((await view.selectList.confirmSelection()).status).toBe("success");
    expect(unsaved.getSelectedBufferRange()).toEqual([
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
      expect(
        lumine.keymaps.findKeyBindings({
          target: view.selectList.getQueryEditor().getElement(),
          keystrokes,
        })[0]?.command,
      ).toBe(command);
    for (const keystrokes of ["shift-enter", "ctrl-shift-enter"])
      expect(
        lumine.keymaps
          .findKeyBindings({ target: view.selectList.getQueryEditor().getElement(), keystrokes })
          .some((binding) => binding.command.startsWith("bookmarks:")),
      ).toBe(false);
  });
});
