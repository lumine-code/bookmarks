const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "../..");
const read = (rel) => fs.readFileSync(path.join(root, rel), "utf8");
const manifest = require("../../package.json");
const menus = JSON.parse(read("menus/main.json"));

const submenuNamed = (items, label) => items.find((item) => item.label === label);
const groupsOf = (items) =>
  items
    .reduce(
      (groups, item) =>
        item.type === "separator"
          ? [...groups, []]
          : [...groups.slice(0, -1), [...groups[groups.length - 1], item]],
      [[]],
    )
    .filter((group) => group.length > 0);

const COMMANDS = [
  "bookmarks:view-all",
  "bookmarks:toggle-bookmark",
  "bookmarks:clear-bookmarks",
  "bookmarks:jump-to-next-bookmark",
  "bookmarks:jump-to-previous-bookmark",
  "bookmarks:select-to-next-bookmark",
  "bookmarks:select-to-previous-bookmark",
];

describe("bookmarks package assets", () => {
  it("names every command in the menu", () => {
    const flat = JSON.stringify(menus.menu);
    for (const command of COMMANDS) {
      assert.ok(flat.includes(`"${command}"`));
    }
  });

  // A package adds to a core menu, it does not restructure one, and a package
  // with more than one command owns a submenu under Packages.
  it("adds one leaf to Edit and keeps the full surface under Packages", () => {
    const edit = submenuNamed(menus.menu, "Edit");
    assert.equal(edit.submenu.length, 1);
    assert.equal(edit.submenu[0].command, "bookmarks:toggle-bookmark");
    assert.equal(edit.submenu[0].submenu, undefined);

    const bookmarks = submenuNamed(submenuNamed(menus.menu, "Packages").submenu, "Bookmarks");
    const items = bookmarks.submenu;
    assert.equal(items.filter((item) => item.type !== "separator").length, COMMANDS.length);
    assert.notEqual(items[0].type, "separator");
    assert.notEqual(items[items.length - 1].type, "separator");

    // Seven commands is past the six that may stay flat.
    const groups = groupsOf(items);
    assert.equal(groups.length, 3);
    for (const group of groups) {
      assert.ok(group.length > 1);
    }
  });

  it("keeps bookmark actions out of the editor context menu", () => {
    assert.equal(menus["context-menu"]?.["lumine-text-editor:not([mini])"], undefined);
  });

  // Core renders one .icon-right per line number and uses it as the fold
  // indicator, matching the click target on class rather than on glyph.
  it("anchors the mark to the gutter edge without taking over the fold indicator", () => {
    const styles = read("styles/main.css");
    // Comments stripped: the block above the rule explains why .icon-right is
    // the thing being avoided, and naming it there is the point.
    const rules = styles.replace(/\/\*[\s\S]*?\*\//g, "");

    assert.ok(!rules.includes(".icon-right"));
    assert.ok(rules.includes("var(--bookmarks-marker-color"));
    // Absolute left fixes the horizontal position independently of the number's
    // digit count, without contributing any layout width.
    assert.match(rules, /padding-left:\s*1\.1em;/);
    assert.match(rules, /position:\s*absolute;/);
    assert.match(rules, /left:\s*0\.3em;/);
    assert.match(rules, /width:\s*0\.5em;/);
  });

  it("keeps the manifest pointed at lumine-code", () => {
    assert.equal(manifest.name, "bookmarks");
    assert.equal(manifest.author, "lumine-code");
    assert.equal(manifest.repository, "https://github.com/lumine-code/bookmarks");
    assert.equal(manifest.bugs.url, "https://github.com/lumine-code/bookmarks/issues");
    assert.equal(manifest.scripts.test, "lumine --test test/integration");
    // The editor runs a bundled package's suite out of node_modules, so a
    // missing test directory would silently remove its integration coverage.
    assert.ok(manifest.files.includes("test/integration"));
  });

  it("uses the one canonical description sentence everywhere it appears", () => {
    const readme = read("README.md").split(/\r?\n/);
    assert.equal(readme[0], "# bookmarks");
    assert.equal(readme[2], manifest.description);
  });
});
