import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
    GsiSeamlessPhotoUrl,
    MapZoomOptions, roundCoordinate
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

test("only the explicit registration action performs a location lookup", async () => {
    const source = await readFile(new URL("./main.tsx", import.meta.url), "utf8");
    assert.match(source, /type: "submit" }, t\("既存検索"\)/);
    assert.match(source, /type: "button", onClick: onFind/);
    assert.match(source, /onFind: findCandidates/);
    assert.equal(source.match(/postJson\("\/locations\/search"/g)?.length, 1);
    assert.match(source.slice(source.indexOf("async function findCandidates"), source.indexOf("async function searchSpots")),
        /postJson\("\/locations\/search", \{ query \}\)/);
});

test("OpenStreetMap credit stays in the search form outside Leaflet", async () => {
    const source = await readFile(new URL("./main.tsx", import.meta.url), "utf8");
    const form = source.slice(source.indexOf("function SearchPanel"), source.indexOf("function EmptyState"));
    assert.match(form, /Nominatim/);
    assert.match(form, /https:\/\/www.openstreetmap.org\/copyright/);
    assert.match(form, /© OpenStreetMap contributors/);
});

test("coordinates round to six decimals, including negative ties", () => {
    assert.equal(roundCoordinate(35.6812355), 35.681236);
    assert.equal(roundCoordinate(-35.1234565), -35.123457);
    assert.equal(roundCoordinate(139.76712549), 139.767125);
    assert.equal(roundCoordinate(-0.0000004), 0);
    assert.equal(roundCoordinate(179.9999999), 180);
    assert.equal(roundCoordinate(35.5), 35.5);
});
