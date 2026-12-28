import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** The exit code of the check over a build that holds these files. */
function check(files: Record<string, string>, spoil?: (root: string) => void): number | null {
  const root = mkdtempSync(join(tmpdir(), "built-css-"));
  try {
    mkdirSync(join(root, "css"));
    for (const [name, css] of Object.entries(files)) writeFileSync(join(root, "css", name), css);
    spoil?.(root);
    return spawnSync(process.execPath, ["scripts/check-built-css.mjs", root]).status;
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

describe("check-built-css", () => {
  const fine = "a{color:var(--lightningcss-light,#000)var(--lightningcss-dark,#fff)}";
  it("passes a build whose colours were all rewritten", () => {
    assert.equal(check({ "a.css": fine, "b c.css": fine, "empty.css": "" }), 0);
  });
  it("finds what is left, whatever the file is called or the case it is in", () => {
    assert.equal(check({ "a.css": fine, "my styles.css": "a{color:light-dark(black,white)}" }), 1);
    assert.equal(check({ "a.css": "a{color:LIGHT-DARK(black,white)}" }), 1);
  });
  it("does not pass when there is nothing to read", () => {
    assert.equal(check({}), 1);
    assert.equal(check({ "a.css": "", "a.js": "light" }), 1);
    assert.equal(
      check({ "a.css": fine }, root => rmSync(root, { recursive: true })),
      1,
    );
  });
  it("does not pass when a file cannot be read", () => {
    // A directory with the name of a stylesheet fails to read for every user, root included.
    assert.equal(
      check({ "a.css": fine }, root => mkdirSync(join(root, "css", "b.css"))),
      1,
    );
    if (process.getuid?.() !== 0)
      assert.equal(
        check({ "a.css": fine, "b.css": fine }, root => chmodSync(join(root, "css", "b.css"), 0)),
        1,
      );
  });
});
