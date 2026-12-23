// Made with Natural Earth. Only geometry and application area codes ship in the image.
import { writeFile } from "node:fs/promises";
import assert from "node:assert/strict";

const base = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/v5.1.2/geojson/";
const continents = new Map([
    ["Asia", 101], ["Europe", 102], ["Africa", 103], ["Oceania", 104],
    ["North America", 105], ["South America", 106], ["Antarctica", 107]
]);

async function readLayer(name, codeFor, rows) {
    const response = await fetch(base + name + ".geojson", { signal: AbortSignal.timeout(180000) });
    if (!response.ok) throw new Error(name + ": " + response.status);
    for (const { properties, geometry } of (await response.json()).features) {
        const code = codeFor(properties);
        if (!code) continue;
        assert(["Polygon", "MultiPolygon"].includes(geometry.type));
        const polygons = geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates;
        for (const rings of polygons) rows.push([code, rings]);
    }
}

const rows = [];
await readLayer("ne_10m_admin_1_states_provinces", p => {
    const match = /^JP-(\d\d)$/.exec(p.iso_3166_2);
    return match && Number(match[1]);
}, rows);
await readLayer("ne_10m_admin_0_countries", p =>
    p.ADM0_A3 === "JPN" || p.ISO_A2 === "JP" ? null : continents.get(p.CONTINENT), rows);
const codes = new Set(rows.map(([code]) => code));
assert.deepEqual(codes, new Set([...Array.from({ length: 47 }, (_, i) => i + 1), ...continents.values()]));
await writeFile("area-boundaries.json", JSON.stringify(rows));
