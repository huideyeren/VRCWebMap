import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("KML export sends the current browser origin for source Spot links", async () => {
    const source = await readFile(new URL("./kml-export.tsx", import.meta.url), "utf8");
    assert.match(source, /exportKmlSpots\(\{\s*spotIds: \[\.\.\.selectedSpotIds\],\s*publicBaseUrl: window\.location\.origin\s*\}\)/);
});

import { filterSpots, setSelection } from "./export-filter.ts";

const areas = [
    {areaCode: 13, categoryOrder: 2}, {areaCode: 14, categoryOrder: 2},
    {areaCode: 27, categoryOrder: 4}, {areaCode: 108, categoryOrder: 15}
];
const spots = [
    {id: "a", name: "ＶＲ Tokyo", description: "公園", areaCode: 13},
    {id: "b", name: "VR 横浜", description: "駅", areaCode: 14},
    {id: "c", name: "VR 大阪", description: "公園", areaCode: 27},
    {id: "d", name: "ヌル島", description: "0,0", areaCode: 108}
];
const find = (q, region) => filterSpots(spots, areas, q, region, false, new Set());

test("search uses normalized terms across names and descriptions with region and prefecture filters", () => {
    assert.deepEqual(find(" vr　公園 ", "group-2"), [spots[0]]);
    assert.deepEqual(find("VR", "group-2"), spots.slice(0, 2));
    assert.deepEqual(find("VR", "area-14"), [spots[1]]);
    assert.deepEqual(find("公園", "area-14"), []);
    assert.deepEqual(find("", "area-108"), [spots[3]]);
    assert.deepEqual(find("  ", ""), spots);
});

test("bulk selection adds only visible rows, preserves previous selections and supports review", () => {
    const original = new Set(["d"]);
    const selected = setSelection(original, find("", "group-2"), true);
    assert.deepEqual([...original], ["d"]);
    assert.deepEqual([...selected], ["d", "a", "b"]);
    const remaining = setSelection(selected, [spots[0]], false);
    assert.deepEqual(filterSpots(spots, areas, "", "", true, remaining), [spots[1], spots[3]]);
    assert.deepEqual(filterSpots(spots, areas, "", "", true, new Set()), []);
});

test("dedicated page is accessible from the map and loads all spots independently", async () => {
    const read = name => readFile(new URL(name, import.meta.url), "utf8");
    assert.match(await read("./main.tsx"), /href="\/kml-export.html"/);
    assert.match(await read("../wwwroot/kml-export.html"), /src="\/assets\/kml-export.js/);
    assert.match(await read("./kml-export.tsx"), /loadSpots\(\)/);
});
