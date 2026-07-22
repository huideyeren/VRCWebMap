import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
    GsiSeamlessPhotoUrl,
    MapZoomOptions
} from "./map-controls.ts";

test("map controls use quarter zoom steps without limiting the map to Japan", async () => {
    assert.equal(MapZoomOptions.zoomSnap, 0.25);
    assert.equal(MapZoomOptions.zoomDelta, 0.25);
    assert.equal(MapZoomOptions.minZoom, 5);
    assert.equal(MapZoomOptions.maxZoom, 19);

    const mapSource = await readFile(new URL("./main.tsx", import.meta.url), "utf8");
    assert.doesNotMatch(mapSource, /maxBounds:\s*L\.latLngBounds/);
});

test("aerial layer uses GSI seamless photo tiles", () => {
    assert.match(GsiSeamlessPhotoUrl, /cyberjapandata\.gsi\.go\.jp\/xyz\/seamlessphoto/);
});

test("aerial layer makes its Japan-only coverage clear", async () => {
    const mapSource = await readFile(new URL("./main.tsx", import.meta.url), "utf8");
    assert.match(mapSource, /航空写真（日本周辺のみ）/);
});
