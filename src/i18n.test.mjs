import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { languages, messages, translate, detectLocale, changeLocale, storageKey, t } from "./i18n.ts";

test("explicit selection overrides language preferences, including Chinese script variants", () => {
    assert.equal(detectLocale("uk", ["ko-KR"]), "uk");
    assert.equal(detectLocale("invalid", ["fr", "ko-KR"]), "ko");
    for (const tag of ["zh-HK", "zh-Hant", "zh-TW", "zh-Hant-CN"]) {
        assert.equal(detectLocale(null, [tag]), "zh-TW");
    }
    for (const tag of ["zh", "zh-CN", "zh-Hans-TW", "zh-SG"]) {
        assert.equal(detectLocale(null, [tag]), "zh-CN");
    }
    assert.equal(detectLocale(null, ["en-GB"]), "en");
    assert.equal(detectLocale(null, []), "ja");
});

test("each label preserves all placeholders in every language", () => {
    const slots = text => (text.match(/\{\d+\}/g) ?? []).sort();
    for (const [key, row] of Object.entries(messages)) {
        assert.equal(row.length, 5);
        for (const value of row) {
            assert.ok(value.trim(), key);
            assert.deepEqual(slots(value), slots(key), key);
        }
    }
    assert.equal(translate("en", "ログイン中: {0}", "友達{1}$&"), "Signed in as 友達{1}$&");
    assert.equal(translate("uk", "未翻訳の文"), "未翻訳の文");
});

test("all UI translation calls and backend area names have entries", async () => {
    for (const file of ["main.tsx", "kml-export.tsx", "admin.tsx", "portal.tsx", "map-ui.ts", "spot-regions.ts", "language-switch.tsx"]) {
        const source = await readFile(new URL(file, import.meta.url), "utf8");
        for (const [, literal] of source.matchAll(/\bt\(("(?:[^"\\]|\\.)*")/g)) {
            assert.ok(Object.hasOwn(messages, JSON.parse(literal)), file + ": " + literal);
        }
    }
    for (const file of ["AreaDefinitions", "AreaCategoryDisplayNames"]) {
        const source = await readFile(new URL("../Models/" + file + ".cs", import.meta.url), "utf8");
        for (const [, name] of source.matchAll(/new\(Area[^,]+, "([^"]+)"/g)) {
            assert.ok(Object.hasOwn(messages, name), name);
        }
    }
});

test("switching updates the document and persists the selection even across page loads", () => {
    const values = new Map();
    globalThis.document = { documentElement: {} };
    globalThis.window = new EventTarget();
    Object.defineProperty(globalThis, "localStorage", {configurable: true, value: {
        setItem: (key, value) => values.set(key, value)
    }});
    let updates = 0;
    window.addEventListener("vrc-language", () => updates++);
    for (const code of Object.keys(languages)) {
        changeLocale(code);
        assert.equal(document.documentElement.lang, code);
        assert.equal(detectLocale(values.get(storageKey), ["ja"]), code);
        assert.equal(t("海洋"), translate(code, "海洋"));
    }
    assert.equal(updates, 6);
    localStorage.setItem = () => { throw new Error("Storage disabled"); };
    changeLocale("uk");
    assert.equal(t("海洋"), "Океан");
    changeLocale("ja");
    delete globalThis.localStorage;
    delete globalThis.document;
    delete globalThis.window;
});
