const { CompositeDisposable, Disposable, ServiceSelection } = require("lumine");

const BookmarkSet = require("./bookmark-set");
const Bookmarks = require("./bookmarks");
const BookmarksProvider = require("./bookmarks-provider");

module.exports = {
  provideBackgroundTips() {
    return {
      packageName: "bookmarks",
      tips: [
        "You can bookmark the line under the cursor with {{ 'bookmarks:toggle-bookmark' | keystroke }}",
        "You can search every bookmark you have set with {{ 'bookmarks:view-all' | keystroke }}",
      ],
    };
  },

  initialize() {
    this.restoredBookmarksByEditorId = {};
    this.layerIds = new WeakMap();
  },

  restoreSessionState(state = {}) {
    this.restoredBookmarksByEditorId = { ...state };
  },

  activate() {
    this.bookmarksView = null;
    this.windowViews = new Map();
    this.editorsBookmarks = [];
    this.bookmarksByEditor = new WeakMap();
    this.disposables = new CompositeDisposable();
    const launcher = (this.launcherSelection = new ServiceSelection());
    const openExternal = (this.openExternalSelection = new ServiceSelection());
    const sets = new WeakMap();
    const refreshOrder = () => {
      for (const { view } of this.windowViews.values()) view.refreshOrder();
    };
    let orderSubscription;
    this.sorting = new ServiceSelection({
      onDidChange(service) {
        orderSubscription?.dispose();
        orderSubscription = service?.onDidChange(refreshOrder, { project: true });
        refreshOrder();
      },
    });
    this.disposables.add(this.sorting, new Disposable(() => orderSubscription?.dispose()));

    const forEditor = (method) => (event) => {
      const editor = lumine.workspace.getTextEditorForElement(event?.target, {
        includeMini: false,
      });
      const bookmarks = editor && this.bookmarksByEditor.get(editor);
      if (bookmarks) bookmarks[method]();
    };
    const hasEditor = (event) =>
      Boolean(
        this.bookmarksByEditor.get(
          lumine.workspace.getTextEditorForElement(event.target, { includeMini: false }),
        ),
      );

    this.disposables.add(
      lumine.commands.add("lumine-workspace", {
        "bookmarks:view-all": {
          description: "List the bookmarks of every open editor and jump to one.",
          didDispatch: async (event) => {
            const window = event.context?.window ?? lumine.workspace.getMainWindow();
            let record = this.windowViews.get(window);
            if (!record) {
              const BookmarksView = require("./bookmarks-view");
              const view = new BookmarksView(this.editorsBookmarks, window, {
                sorting: this.sorting,
                getLauncher: () => launcher.current,
                getOpenExternal: () => openExternal.current,
              });
              const lease = window.onWillDestroy(() => {
                this.windowViews.delete(window);
                lease.dispose();
                void view.destroy();
              });
              record = { view, lease };
              this.windowViews.set(window, record);
              if (window.isMain()) this.bookmarksView = view;
            }
            await record.view.show();
          },
        },
      }),
      lumine.commands.add("lumine-text-editor:not([mini])", {
        "bookmarks:toggle-bookmark": {
          description: "Add or remove a bookmark on the line holding the cursor.",
          isAvailable: hasEditor,
          didDispatch: forEditor("toggleBookmark"),
        },
        "bookmarks:jump-to-next-bookmark": {
          description: "Select the next bookmarked line, wrapping at the end.",
          isAvailable: hasEditor,
          didDispatch: forEditor("jumpToNextBookmark"),
        },
        "bookmarks:jump-to-previous-bookmark": {
          description: "Select the previous bookmarked line, wrapping at the start.",
          isAvailable: hasEditor,
          didDispatch: forEditor("jumpToPreviousBookmark"),
        },
        "bookmarks:select-to-next-bookmark": {
          description: "Extend the selection to the next bookmarked line.",
          isAvailable: hasEditor,
          didDispatch: forEditor("selectToNextBookmark"),
        },
        "bookmarks:select-to-previous-bookmark": {
          description: "Extend the selection to the previous bookmarked line.",
          isAvailable: hasEditor,
          didDispatch: forEditor("selectToPreviousBookmark"),
        },
        "bookmarks:clear-bookmarks": {
          description: "Remove every bookmark from this editor.",
          isAvailable: hasEditor,
          didDispatch: forEditor("clearBookmarks"),
        },
      }),
    );

    // The persistent layer lives on the buffer. A split needs its own
    // DisplayMarkers and decorations, even when it shares every bookmark.
    this.disposables.add(
      lumine.workspace.observeTextEditorBuffers((buffer, _getEditor, getEditors) => {
        const restored = getEditors().find(
          (editor) => this.restoredBookmarksByEditorId?.[editor.id],
        );
        const layerId =
          this.layerIds.get(buffer) ??
          (restored && this.restoredBookmarksByEditorId[restored.id].markerLayerId);
        const set = new BookmarkSet(buffer, layerId, () => {
          for (const editor of getEditors()) this.bookmarksByEditor.get(editor)?.notifyChanged();
          this.refreshViews();
        });
        this.layerIds.set(buffer, set.layer.id);
        sets.set(buffer, set);
        return new CompositeDisposable(
          set,
          buffer.onDidChangePath(() => {
            if (set.layer.getMarkerCount()) this.refreshViews();
          }),
          new Disposable(() => sets.delete(buffer)),
        );
      }),
      lumine.workspace.observeTextEditors((editor) => {
        if (editor.isDestroyed() || this.bookmarksByEditor.has(editor)) return;
        const buffer = editor.getBuffer();
        const set = sets.get(buffer);
        // Consume each restored editor id once, including all splits of this buffer.
        delete this.restoredBookmarksByEditorId?.[editor.id];
        const bookmarks = new Bookmarks(editor, set);
        this.editorsBookmarks.push(bookmarks);
        this.bookmarksByEditor.set(editor, bookmarks);
        bookmarks.disposables.add(
          editor.onDidDestroy(() => {
            const index = this.editorsBookmarks.indexOf(bookmarks);
            if (index !== -1) this.editorsBookmarks.splice(index, 1);
            this.bookmarksByEditor.delete(editor);
            bookmarks.deactivate();
            if (sets.has(buffer) && set.layer.getMarkerCount()) this.refreshViews();
            lumine.commands.invalidateAvailability();
          }),
        );
        lumine.commands.invalidateAvailability();
      }),
    );
  },

  refreshViews() {
    for (const { view } of this.windowViews.values()) {
      if (!view.selectListHost.isVisible()) continue;
      void view.refresh().catch((error) => {
        if (!view.destroyed) console.error("Unable to refresh bookmarks", error);
      });
    }
  },

  deactivate() {
    this.launcherSelection?.dispose();
    this.openExternalSelection?.dispose();
    for (const { view, lease } of this.windowViews?.values() || []) {
      lease.dispose();
      view.destroy();
    }
    this.windowViews?.clear();
    this.bookmarksView = null;

    this.restoredBookmarksByEditorId = this.serializeSessionState();
    for (const bookmarks of this.editorsBookmarks ?? []) bookmarks.deactivate();
    this.editorsBookmarks = [];
    this.bookmarksByEditor = new WeakMap();
    this.disposables?.dispose();
  },

  serializeSessionState() {
    const bookmarksByEditorId = { ...this.restoredBookmarksByEditorId };
    for (let bookmarks of this.editorsBookmarks ?? []) {
      bookmarksByEditorId[bookmarks.editor.id] = bookmarks.serialize();
    }
    return bookmarksByEditorId;
  },

  provideBookmarks() {
    this.bookmarksProvider ??= new BookmarksProvider(this);
    return this.bookmarksProvider;
  },

  consumeTreeViewSorting(service, delivery) {
    return this.sorting?.add(service, delivery) ?? new Disposable();
  },

  consumeLauncher(service, delivery) {
    return this.launcherSelection?.add(service, delivery) ?? new Disposable();
  },

  consumeOpenExternal(service, delivery) {
    return this.openExternalSelection?.add(service, delivery) ?? new Disposable();
  },
};
