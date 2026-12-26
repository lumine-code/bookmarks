const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
describe("Bookmarks initialization cleanup", () => {
  it("unloads a recovery bootstrap before editor observers have activated", async () => {
    const pack = lumine.packages.loadPackage("bookmarks");
    pack.requireMainModule();
    pack.initializeForExternalUse("document restoration");
    assert.equal(pack.mainInitialized, true);
    assert.equal(pack.mainActivated, false);

    await lumine.packages.unloadPackage("bookmarks", { serialize: false });

    assert.equal(lumine.packages.isPackageLoaded("bookmarks"), false);
  });
});
