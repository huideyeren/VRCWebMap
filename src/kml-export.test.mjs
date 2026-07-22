import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("KML export sends the current browser origin for source Spot links", async () => {
    const source = await readFile(new URL("./main.tsx", import.meta.url), "utf8");
    assert.match(source, /exportKmlSpots\(\{\s*spotIds: \[\.\.\.selectedSpotIds\],\s*publicBaseUrl: window\.location\.origin\s*\}\)/);
});

test("KML export panel can select all displayed Spots or clear the selection", async () => {
    const source = await readFile(new URL("./main.tsx", import.meta.url), "utf8");
    assert.match(source, /function selectAllSpotExports\(\)\s*\{\s*setSelectedSpotIds\(new Set\(spots\.map\(spot => spot\.id\)\)\);/);
    assert.match(source, /function clearSpotExportSelection\(\)\s*\{\s*setSelectedSpotIds\(new Set\(\)\);/);
    assert.match(source, /全選択/);
    assert.match(source, /選択をクリア/);
});
