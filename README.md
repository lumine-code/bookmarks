# bookmarks

Mark lines in the editor and jump back to them.

Fork of [pulsar-edit/pulsar](https://github.com/pulsar-edit/pulsar) (`packages/bookmarks`).

## Features

- **Line bookmarks**: toggle a bookmark on any line and see it highlighted in the gutter.
- **Quick navigation**: jump to the next or previous bookmark in the editor.
- **Range selection**: select the text between the cursor and the surrounding bookmarks.
- **Bookmark browser**: view all bookmarks across open editors and jump straight to one.

![Bookmark important lines and navigate between them in the editor.](.github/demo.png)

## Installation

To install `bookmarks` search for it in the Install pane of the Lumine settings, or run the command `lumine --install lumine-code/bookmarks`.

## Commands

Commands available in `lumine-workspace`:

- `bookmarks:view-all`: view all bookmarks in a searchable list.

Commands available in `lumine-text-editor:not([mini])`:

- `bookmarks:toggle-bookmark`: add or remove a bookmark on the current line,
- `bookmarks:clear-bookmarks`: remove all bookmarks in the editor,
- `bookmarks:jump-to-next-bookmark`: select the next bookmark,
- `bookmarks:jump-to-previous-bookmark`: select the previous bookmark,
- `bookmarks:select-to-next-bookmark`: extend the selection to the next bookmark,
- `bookmarks:select-to-previous-bookmark`: extend the selection to the previous bookmark.

Commands available in `.bookmarks-view`:

- `bookmarks:open-bookmark`: activate the bookmarked editor and select its range,
- `bookmarks:open-selected-with`: choose an opener for a bookmarked local file,
- `bookmarks:open-selected-external`: open that file in its external application,
- `bookmarks:show-selected-in-folder`: reveal that file in the system file manager.

## Usage

Very long bookmarked lines use bounded previews around the bookmark column, with ellipses marking omitted display text. The picker filters these previews together with the complete file name and path; opening a bookmark always uses its original source position.

## Customization

The colour of the mark in the gutter is a custom property. Set it in your `styles.css`:

```css
lumine-text-editor {
  --bookmarks-marker-color: #e5c07b;
}
```

A bookmarked line carries the `bookmarked` class on three decorations, so a bookmark can be styled wherever it shows. `.line-number.bookmarked` is the gutter row, `.line.bookmarked` the line itself, and `.highlight.bookmarked` the bookmarked text — the last only when the bookmark covers a range rather than a single point.

```css
lumine-text-editor .line.bookmarked {
  background-color: rgba(229, 192, 123, 0.08);
}
```

## Services

- `tree-view.sorting`: consumed to order documents in the bookmark browser before searching.
- [`bookmarks`](docs/bookmarks.md): provided to expose the list of bookmarks to any package that wants to know about them.
- `launcher`: consumed to choose an opener for a bookmarked file at its saved position.
- `open-external`: consumed to open a bookmarked file in its default application or reveal it in the file manager.

## Contributing

Got ideas to make this package better, found a bug, or want to help add new features? Just drop your thoughts on GitHub. Any feedback is welcome!
