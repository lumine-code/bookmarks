const { CompositeDisposable, Disposable } = require("lumine");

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
    this.launcherEdges = new Set();
    this.openExternalEdges = new Set();
    const watchedEditors = new WeakSet();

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
                getLauncher: () => this.getLauncher(),
                getOpenExternal: () => this.getOpenExternal(),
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

    // Through `this.disposables` like everything else: left bare, the observer
    // outlived `deactivate()`, so disabling the package did not stop it and
    // every enable added another. An editor opened after one off/on cycle got
    // two instances, two persistent marker layers and six decoration layers,
    // and the provider's lookup found the stale one.
    this.disposables.add(
      lumine.workspace.observeTextEditors((textEditor) => {
        if (watchedEditors.has(textEditor)) {
          return;
        }

        // Consume the entry. The map is deserialization state for the editors
        // that existed when the window was serialized, and an id is handed out
        // again only once those editors are gone. Left in place, a later editor
        // landing on a matching id adopts it, and `getMarkerLayer` can then
        // return a different live layer in the same buffer — which this
        // instance would decorate as bookmarks and clear-bookmarks would empty.
        let bookmarks;
        const state = this.restoredBookmarksByEditorId?.[textEditor.id];
        delete this.restoredBookmarksByEditorId?.[textEditor.id];
        if (state) {
          bookmarks = Bookmarks.deserialize(textEditor, state);
        } else {
          bookmarks = new Bookmarks(textEditor);
        }

        this.editorsBookmarks.push(bookmarks);
        this.bookmarksByEditor.set(textEditor, bookmarks);
        lumine.commands.invalidateAvailability();
        watchedEditors.add(textEditor);
        this.disposables.add(
          textEditor.onDidDestroy(() => {
            const index = this.editorsBookmarks.indexOf(bookmarks);
            if (index !== -1) {
              this.editorsBookmarks.splice(index, 1);
            }

            bookmarks.destroy();
            this.bookmarksByEditor.delete(textEditor);
            lumine.commands.invalidateAvailability();
            watchedEditors.delete(textEditor);
          }),
        );
      }),
    );
  },

  deactivate() {
    for (const { view, lease } of this.windowViews?.values() || []) {
      lease.dispose();
      view.destroy();
    }
    this.windowViews?.clear();
    this.bookmarksView = null;
    this.launcherEdges?.clear();
    this.openExternalEdges?.clear();

    for (let bookmarks of this.editorsBookmarks ?? []) {
      bookmarks.deactivate();
    }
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

  consumeLauncher(service) {
    if (!this.disposables || this.disposables.disposed) return new Disposable();
    const edges = this.launcherEdges;
    const edge = { service };
    edges.add(edge);
    return new Disposable(() => edges.delete(edge));
  },

  getLauncher() {
    return [...this.launcherEdges].at(-1)?.service;
  },

  consumeOpenExternal(service) {
    if (!this.disposables || this.disposables.disposed) return new Disposable();
    const edges = this.openExternalEdges;
    const edge = { service };
    edges.add(edge);
    return new Disposable(() => edges.delete(edge));
  },

  getOpenExternal() {
    return [...this.openExternalEdges].at(-1)?.service;
  },
};
