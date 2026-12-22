import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("map legend stays in the left-bottom corner away from Leaflet controls", async () => {
    const stylesheet = await readFile(new URL("../wwwroot/styles.css", import.meta.url), "utf8");
    const mobileStart = stylesheet.indexOf("@media (max-width: 560px)");
    const baseRules = stylesheet.slice(0, mobileStart);
    const mobileRules = stylesheet.slice(mobileStart);

    assert.match(baseRules, /\.map-legend\s*\{[\s\S]*?top:\s*auto;[\s\S]*?right:\s*auto;[\s\S]*?bottom:\s*18px;[\s\S]*?left:\s*16px;/);
    assert.match(mobileRules, /\.map-legend\s*\{[\s\S]*?right:\s*auto;[\s\S]*?bottom:\s*12px;[\s\S]*?left:\s*10px;/);
});

test("map stylesheet has a versioned URL so layout fixes are not hidden by a stale browser cache", async () => {
    const page = await readFile(new URL("../wwwroot/index.html", import.meta.url), "utf8");

    assert.match(page, /href="\/styles\.css\?v=[^"]+"/);
    assert.match(page, /src="\/assets\/app\.js\?v=[^"]+"/);
});
