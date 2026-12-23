import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import { downloadText, exportKmlSpots, loadAreas, loadSpots } from "./main";
import { filterSpots, setSelection, type ExportArea, type ExportSpot } from "./export-filter";
import { LanguageSwitch, useLocale } from "./language-switch";
import { t } from "./i18n";

function ExportPage() {
    const language = useLocale();
    const dateFormat = useMemo(() => new Intl.DateTimeFormat(language, {
        timeZone: "Asia/Tokyo", dateStyle: "medium", timeStyle: "medium", hourCycle: "h23"
    }), [language]);
    const [spots, setSpots] = useState<ExportSpot[]>([]);
    const [areas, setAreas] = useState<ExportArea[]>([]);
    const [query, setQuery] = useState("");
    const [region, setRegion] = useState("");
    const [selectedOnly, setSelectedOnly] = useState(false);
    const [selectedSpotIds, setSelected] = useState(new Set<string>());
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState("");

    useEffect(() => {
        document.title = t("KMLエクスポート") + " - VRC Web Map";
    }, [language]);

    useEffect(() => {
        Promise.all([loadSpots(), loadAreas()]).then(([items, metadata]) => {
            setSpots(items);
            setAreas(metadata);
        }).catch(error => setMessage(error.message)).finally(() => setLoading(false));
    }, []);

    const byCode = useMemo(() => new Map(areas.map(a => [a.areaCode, a])), [areas]);
    const groups = useMemo(() => {
        const grouped = new Map<number, ExportArea[]>();
        for (const area of areas) {
            const group = grouped.get(area.categoryOrder) ?? [];
            group.push(area);
            grouped.set(area.categoryOrder, group);
        }
        return [...grouped].sort(([a], [b]) => a - b);
    }, [areas]);
    const shown = useMemo(() => filterSpots(spots, areas, query, region, selectedOnly, selectedSpotIds),
        [spots, areas, query, region, selectedOnly, selectedSpotIds]);
    const checked = shown.filter(s => selectedSpotIds.has(s.id)).length;

    async function save() {
        setBusy(true);
        setMessage("");
        try {
            const result = await exportKmlSpots({
                spotIds: [...selectedSpotIds],
                publicBaseUrl: window.location.origin
            });
            const missing = result.missingSpotIds?.length ?? 0;
            const count = selectedSpotIds.size - missing;
            if (count) downloadText(result.content, result.fileName, "application/vnd.google-earth.kml+xml");
            setMessage(t("{0} 件の Spot をKMLとして出力しました。", count) +
                (missing ? " " + t("削除済みのため {0} 件を除外しました。", missing) : ""));
        } catch (error) {
            setMessage(error.message);
        } finally {
            setBusy(false);
        }
    }

    return <main className="admin-console export-page">
        <header className="admin-console-header">
            <div>
                <p className="eyebrow">VRC Web Map</p>
                <h1>{t("KMLエクスポート")}</h1>
                <p className="meta">{t("出力データには出典、登録者名、登録日時、元Spotへのリンクを含めます。")}</p>
            </div>
            <div className="actions">
                <LanguageSwitch />
                <a className="menu-button secondary" href="/">{t("地図へ戻る")}</a>
            </div>
        </header>
        <section className="admin-table-section">
            <div className="admin-filter-bar">
                <label>{t("地点名・説明")}
                    <input type="search" value={query} onChange={e => setQuery(e.target.value)} />
                </label>
                <label>{t("都道府県/地域")}
                    <select value={region} onChange={e => setRegion(e.target.value)}>
                        <option value="">{t("すべての地域")}</option>
                        {groups.map(([order, list]) => list.length === 1
                            ? <option key={order} value={"area-" + list[0].areaCode}>{t(list[0].areaName)}</option>
                            : <optgroup key={order} label={t(list[0].categoryName)}>
                                <option value={"group-" + order}>{t(list[0].categoryName)}</option>
                                {list.map(a => <option key={a.areaCode} value={"area-" + a.areaCode}>{t(a.areaName)}</option>)}
                            </optgroup>)}
                    </select>
                </label>
                <button className="secondary" onClick={() => {
                    setQuery(""); setRegion(""); setSelectedOnly(false);
                }}>{t("絞り込みを解除")}</button>
            </div>
            <div className="export-tools">
                <span className="table-count">{t("表示中: {0} 件", shown.length)} / {spots.length}</span>
                <label><input type="checkbox" checked={selectedOnly}
                    onChange={e => setSelectedOnly(e.target.checked)} /> {t("選択中のみ")}</label>
                <button className="secondary" disabled={busy || checked === shown.length}
                    onClick={() => setSelected(setSelection(selectedSpotIds, shown, true))}>{t("表示中を全選択")}</button>
                <button className="secondary" disabled={busy || !selectedSpotIds.size}
                    onClick={() => setSelected(new Set())}>{t("選択をクリア")}</button>
            </div>
            <div className="table-scroll">
                <table className="admin-table">
                    <thead><tr><th>{t("地点名・説明")}</th><th>{t("地域")}</th><th>{t("登録者")}<br />{t("登録日時")} (JST)</th></tr></thead>
                    <tbody>{shown.map(spot => <tr key={spot.id} className={selectedSpotIds.has(spot.id) ? "chosen" : ""}>
                        <td><label>
                            <input type="checkbox" checked={selectedSpotIds.has(spot.id)} disabled={busy}
                                onChange={e => setSelected(setSelection(selectedSpotIds, [spot], e.target.checked))} />
                            <span><strong>{spot.name}</strong><small>{spot.description}</small></span>
                        </label></td>
                        <td>{t(byCode.get(spot.areaCode)?.areaName ?? "未定義地域")}</td>
                        <td>{spot.registeredByDisplayName}<br />
                            {spot.registeredAt
                                ? <time dateTime={spot.registeredAt}>{dateFormat.format(new Date(spot.registeredAt))}</time>
                                : t("不明")}
                        </td>
                    </tr>)}</tbody>
                </table>
                {!shown.length && <p className="export-empty">{loading ? t("読み込み中…") :
                    !spots.length ? t("出力できるSpotはまだありません。") : t("検索条件に一致する Spot は見つかりませんでした。")}</p>}
            </div>
        </section>
        <footer className="export-tools" role="status">
            <strong>{t("選択 {0} 件（うち表示外 {1} 件）", selectedSpotIds.size, selectedSpotIds.size - checked)}</strong>
            {message && <span>{message}</span>}
            <button disabled={busy || !selectedSpotIds.size} onClick={save}>
                {busy ? t("出力中...") : t("選択した {0} 件を出力", selectedSpotIds.size)}
            </button>
        </footer>
    </main>;
}

createRoot(document.getElementById("root")!).render(<ExportPage />);
