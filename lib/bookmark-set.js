const lastCoveredRow = require("./bookmark-range");

const rowsOverlap = (a, b) => a.start.row <= lastCoveredRow(b) && b.start.row <= lastCoveredRow(a);

// Coordinates and invalidation belong to the buffer. Each split projects the
// same layer through its own folds and soft wraps.
module.exports = class BookmarkSet {
  constructor(buffer, layerId, notify) {
    this.buffer = buffer;
    this.layer = layerId != null ? buffer.getMarkerLayer(layerId) : null;
    if (!this.layer) {
      this.layer = buffer.addMarkerLayer({ persistent: true, destroyInvalidatedMarkers: true });
    } else {
      this.layer.destroyInvalidatedMarkers = true;
      // Restored invalid marks have no future edit guaranteed to remove them.
      const stale = this.layer.findMarkers({ valid: false });
      if (stale.length)
        buffer.batchMarkerLayerUpdates(() => stale.forEach((mark) => mark.destroy()));
    }

    this.count = this.layer.getMarkerCount();
    this.changed = false;
    this.subscription = this.layer.onDidUpdate(() => {
      const count = this.layer.getMarkerCount();
      if (!this.changed && count === this.count) return;
      this.changed = false;
      this.count = count;
      if (!buffer.isDestroyed()) notify();
    });
  }

  dispose() {
    this.subscription.dispose();
  }

  toggle(ranges) {
    // Decide every selection against the original set. Disjoint selections
    // on the same row must not toggle the new marker back off.
    const doomed = new Set();
    const additions = [];
    for (const range of ranges.sort((a, b) => a.compare(b))) {
      const existing = this.layer
        .findMarkers({ intersectsRowRange: [range.start.row, lastCoveredRow(range)] })
        .filter((marker) => rowsOverlap(marker.getRange(), range));
      if (existing.length) {
        for (const bookmark of existing) doomed.add(bookmark);
      } else {
        const previous = additions.at(-1);
        if (previous && rowsOverlap(previous, range))
          additions[additions.length - 1] = previous.union(range);
        else additions.push(range);
      }
    }

    if (!doomed.size && !additions.length) return;
    this.buffer.batchMarkerLayerUpdates(() => {
      // A toggle can add and remove the same number of bookmarks.
      this.changed = true;
      for (const bookmark of doomed) bookmark.destroy();
      for (const range of additions)
        this.layer.markRange(range, { invalidate: "surround", exclusive: true });
    });
  }
};
