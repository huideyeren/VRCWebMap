import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import test from "node:test";

const root = new URL("../wwwroot/", import.meta.url);

test("all pages reference the local favicon and leave frame-ancestors to the HTTP header", async () => {
    const pages = (await readdir(root)).filter(name => name.endsWith(".html"));
    assert.ok(pages.includes("index.html"));
    for (const page of pages) {
        const html = await readFile(new URL(page, root), "utf8");
        assert.doesNotMatch(html, /<meta\b[^>]*frame-ancestors/i, page);
        assert.match(html, /<link rel="icon" href="\/favicon\.ico"/, page);
    }
    const icon = await readFile(new URL("favicon.ico", root));
    assert.equal(icon.readUInt32LE(0), 0x00010000);
    assert.ok(icon.readUInt16LE(4) > 0);
});
