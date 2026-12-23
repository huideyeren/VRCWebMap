import { t } from "./i18n";
import { LanguageSwitch, useLocale } from "./language-switch";
import React, { useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import {
    AdminPanel,
    formatAreaName,
    getSpot,
    loadAreas,
    loadCurrentUser,
    loadSpots,
    postJson,
    unwrap
} from "./main";

function AdminApp() {
    const language = useLocale();
    useEffect(() => {
        document.title = t("管理用画面") + " - VRC Web Map";
    }, [language]);
    const [currentUser, setCurrentUser] = useState(null);
    const [isAuthLoaded, setIsAuthLoaded] = useState(false);
    const [rawAreas, setAreas] = useState([]);
    const areas = useMemo(() => rawAreas.map(area => ({
        ...area, areaName: t(area.areaName), categoryName: t(area.categoryName)
    })), [rawAreas, language]);
    const [spots, setSpots] = useState([]);
    const [users, setUsers] = useState([]);
    const [selectedDetails, setSelectedDetails] = useState(null);
    const [activeTab, setActiveTab] = useState("spots");
    const [spotQuery, setSpotQuery] = useState("");
    const [areaCode, setAreaCode] = useState("");
    const [message, setMessage] = useState("");

    useEffect(() => {
        loadCurrentUser()
            .then((user) => {
                setCurrentUser(user);
                setIsAuthLoaded(true);
                if (user?.isAdmin) {
                    return Promise.all([loadAreas(), loadSpots(), loadUsers()]);
                }

                return null;
            })
            .then((loaded) => {
                if (!loaded) {
                    return;
                }

                setAreas(loaded[0]);
                setSpots(loaded[1]);
                setUsers(loaded[2]);
            })
            .catch((error) => {
                setMessage(error.message);
                setIsAuthLoaded(true);
            });
    }, []);

    const filteredSpots = useMemo(() => {
        const term = spotQuery.trim().toLocaleLowerCase();
        return spots.filter((spot) =>
            (!term || spot.name.toLocaleLowerCase().includes(term)) &&
            (!areaCode || String(spot.areaCode) === areaCode));
    }, [spots, spotQuery, areaCode]);

    async function refreshSpots() {
        setSpots(await loadSpots());
    }

    async function selectSpot(spot) {
        setMessage("");
        try {
            setSelectedDetails(await getSpot(spot.id));
        } catch (error) {
            setMessage(error.message);
        }
    }

    async function refreshSelectedSpot(spotId = selectedDetails?.spot?.id) {
        await refreshSpots();
        if (spotId) {
            setSelectedDetails(await getSpot(spotId));
        }
    }

    async function updateAdministrator(user) {
        const nextStatus = !user.isAdmin;
        const action = nextStatus ? t("管理者に設定") : t("管理者権限を解除");
        if (!confirm(t("{0} を{1}しますか？", user.vrChatDisplayName ?? user.username, action))) {
            return;
        }

        setMessage("");
        try {
            await postJson("/users/admin-status", {
                discordUserId: user.discordUserId,
                isAdmin: nextStatus
            });
            setUsers(await loadUsers());
            setMessage(t("{0} の権限を更新しました。", user.vrChatDisplayName ?? user.username));
        } catch (error) {
            setMessage(error.message);
        }
    }

    async function logout() {
        await postJson("/auth/logout", {});
        window.location.href = "/";
    }

    if (!isAuthLoaded) {
        return React.createElement(StatusPage, { title: t("管理用画面を読み込み中"), message: t("認証状態を確認しています。") });
    }

    if (!currentUser) {
        return React.createElement(StatusPage, {
            title: t("Discordログインが必要です"),
            message: t("管理用画面を開くにはログインしてください。"),
            action: React.createElement("a", { className: "menu-button", href: "/auth/discord/login" }, t("Discordでログイン"))
        });
    }

    if (!currentUser.isAdmin) {
        return React.createElement(StatusPage, {
            title: t("管理者権限が必要です"),
            message: t("この画面はVRC Web Mapの管理者だけが利用できます。")
        });
    }

    return React.createElement("div", { className: "admin-console" },
        React.createElement("header", { className: "admin-console-header" },
            React.createElement("div", null,
                React.createElement("p", { className: "eyebrow" }, "VRC Web Map / " + t("地図管理")),
                React.createElement("h1", null, t("地図管理台帳")),
                React.createElement("p", { className: "meta" }, t("{0} として管理中", currentUser.vrChatDisplayName ?? currentUser.displayName ?? currentUser.username))
            ),
            React.createElement("div", { className: "actions" },
                <LanguageSwitch />,
                React.createElement("a", { className: "menu-button secondary", href: "/" }, t("地図へ戻る")),
                React.createElement("button", { type: "button", className: "secondary", onClick: logout }, t("ログアウト"))
            )
        ),
        React.createElement("nav", { className: "admin-tabs", "aria-label": t("管理機能") },
            React.createElement(TabButton, { id: "spots", activeTab, onChange: setActiveTab }, t("Spot管理 {0}", spots.length)),
            React.createElement(TabButton, { id: "users", activeTab, onChange: setActiveTab }, t("ユーザー管理 {0}", users.length))
        ),
        message ? React.createElement("p", { className: "notice admin-notice", role: "status" }, message) : null,
        !currentUser.hasVRChatDisplayName
            ? React.createElement("p", { className: "notice admin-notice" }, t("書き込み操作を行う前に、地図画面のプロフィール設定でVRChat表示名を登録してください。"))
            : null,
        activeTab === "spots" ? React.createElement("main", { className: "admin-workspace" },
            React.createElement("section", { className: "admin-table-section" },
                currentUser.hasVRChatDisplayName && <AreaRepair areas={areas} refresh={() => refreshSelectedSpot()} />,
                React.createElement("div", { className: "admin-filter-bar" },
                    React.createElement("label", null, t("Spot名"),
                        React.createElement("input", {
                            type: "search",
                            value: spotQuery,
                            placeholder: t("Spot名で絞り込み"),
                            onChange: (event) => setSpotQuery(event.target.value)
                        })
                    ),
                    React.createElement("label", null, t("地域"),
                        React.createElement("select", {
                            value: areaCode,
                            onChange: (event) => setAreaCode(event.target.value)
                        } as React.SelectHTMLAttributes<HTMLSelectElement>,
                            React.createElement("option", { value: "" }, t("すべての地域")),
                            areas.map((area) => React.createElement("option", { key: area.areaCode, value: area.areaCode }, area.areaName))
                        )
                    ),
                    React.createElement("span", { className: "table-count" }, `${filteredSpots.length} / ${spots.length}`)
                ),
                React.createElement("div", { className: "table-scroll" },
                    React.createElement("table", { className: "admin-table" },
                        React.createElement("thead", null,
                            React.createElement("tr", null,
                                React.createElement("th", null, t("地点")),
                                React.createElement("th", null, t("地域")),
                                React.createElement("th", null, t("緯度")),
                                React.createElement("th", null, t("経度")),
                                React.createElement("th", null, t("登録者")),
                                React.createElement("th", null, t("操作"))
                            )
                        ),
                        React.createElement("tbody", null,
                            filteredSpots.map((spot) => React.createElement("tr", { key: spot.id },
                                React.createElement("td", { className: "table-primary" }, spot.name),
                                React.createElement("td", null, formatAreaName(spot.areaCode, areas)),
                                React.createElement("td", { className: "numeric" }, Number(spot.latitude).toFixed(6)),
                                React.createElement("td", { className: "numeric" }, Number(spot.longitude).toFixed(6)),
                                React.createElement("td", { className: "utility-text" }, spot.registeredByDisplayName),
                                React.createElement("td", null,
                                    React.createElement("button", { type: "button", className: "secondary compact", onClick: () => selectSpot(spot) }, t("編集"))
                                )
                            ))
                        )
                    )
                )
            ),
            selectedDetails ? React.createElement("section", { className: "admin-editor-stage" },
                React.createElement("div", { className: "admin-editor-heading" },
                    React.createElement("div", null,
                        React.createElement("p", { className: "eyebrow" }, t("選択中の地図情報")),
                        React.createElement("h2", null, selectedDetails.spot.name)
                    ),
                    React.createElement("button", { type: "button", className: "secondary compact", onClick: () => setSelectedDetails(null) }, t("閉じる"))
                ),
                React.createElement(AdminPanel, {
                    spot: selectedDetails.spot,
                    worlds: selectedDetails.vrChatWorlds ?? [],
                    placeInfos: selectedDetails.placeInfos ?? [],
                    webLinks: selectedDetails.webLinks ?? [],
                    comments: selectedDetails.comments ?? [],
                    areas,
                    currentUser,
                    onChanged: refreshSelectedSpot,
                    onDeleted: async () => {
                        setSelectedDetails(null);
                        await refreshSpots();
                    },
                    onMessage: setMessage
                })
            ) : null
        ) : null,
        activeTab === "users" ? React.createElement(UserTable, {
            users,
            currentUser,
            onToggle: updateAdministrator
        }) : null
    );
}

function TabButton({ id, activeTab, onChange, children = null }) {
    return React.createElement("button", {
        type: "button",
        className: activeTab === id ? "active" : "",
        "aria-current": activeTab === id ? "page" : undefined,
        onClick: () => onChange(id)
    }, children);
}

function UserTable({ users, currentUser, onToggle }) {
    return React.createElement("main", { className: "admin-workspace" },
        React.createElement("section", { className: "admin-table-section" },
            React.createElement("div", { className: "table-scroll" },
                React.createElement("table", { className: "admin-table" },
                    React.createElement("thead", null,
                        React.createElement("tr", null,
                            React.createElement("th", null, t("VRChat表示名")),
                            React.createElement("th", null, "Discord"),
                            React.createElement("th", null, "Discord ID"),
                            React.createElement("th", null, t("権限")),
                            React.createElement("th", null, t("操作"))
                        )
                    ),
                    React.createElement("tbody", null,
                        users.map((user) => {
                            const protectedAdmin = user.isInitialAdmin || user.discordUserId === currentUser.discordUserId;
                            return React.createElement("tr", { key: user.discordUserId },
                                React.createElement("td", { className: "table-primary" }, user.vrChatDisplayName ?? t("未登録")),
                                React.createElement("td", null, user.username),
                                React.createElement("td", { className: "utility-text" }, user.discordUserId),
                                React.createElement("td", null,
                                    React.createElement("span", { className: user.isAdmin ? "status-chip admin" : "status-chip" },
                                        user.isInitialAdmin ? t("初期管理者") : user.isAdmin ? t("管理者") : t("一般"))
                                ),
                                React.createElement("td", null,
                                    React.createElement("button", {
                                        type: "button",
                                        className: user.isAdmin ? "danger compact" : "secondary compact",
                                        disabled: user.isAdmin && protectedAdmin,
                                        onClick: () => onToggle(user)
                                    }, user.isAdmin ? t("権限を解除") : t("管理者に設定"))
                                )
                            );
                        })
                    )
                )
            )
        )
    );
}

function StatusPage({ title, message, action = null }) {
    return React.createElement("main", { className: "admin-status-page" },
        React.createElement("section", { className: "document-card" },
            React.createElement("p", { className: "eyebrow" }, "VRC Web Map / " + t("地図管理")),
            React.createElement("h1", null, title),
            React.createElement("p", { className: "meta" }, message),
            React.createElement("div", { className: "actions" },
                <LanguageSwitch />,
                action,
                React.createElement("a", { className: "menu-button secondary", href: "/" }, t("地図へ戻る"))
            )
        )
    );
}

async function loadUsers() {
    const body = await postJson("/users/list", {});
    return unwrap(body).users ?? [];
}

const root = document.querySelector("#root");
if (root) {
    createRoot(root).render(React.createElement(AdminApp));
}

function AreaRepair({ areas, refresh }) {
    const [preview, setPreview] = useState(null);
    const [selected, setSelected] = useState(new Set<string>());
    const [busy, setBusy] = useState(false);
    const [notice, setNotice] = useState("");
    const candidates = preview?.candidates ?? [];

    async function run(apply: boolean) {
        const changes = apply ? candidates.filter(c => selected.has(c.id)) : [];
        if (apply && (!changes.length || !window.confirm(t("選択した {0} 件のエリアを変更しますか？", changes.length)))) return;
        setBusy(true);
        setNotice("");
        try {
            const result = unwrap(await postJson("/spots/reassign-areas", { selected: changes }));
            setPreview(result);
            setSelected(new Set());
            if (apply) {
                setNotice(t("更新 {0} 件、変更済みなどでスキップ {1} 件", result.updated, result.skipped));
                await refresh();
            }
        } catch (error) {
            setPreview(null);
            setNotice(error.message + t(" 一覧を再読み込みして結果を確認してください。"));
        } finally {
            setBusy(false);
        }
    }

    return <details className="admin-card">
        <summary>{t("座標からエリアを再設定")}</summary>
        <p>{t("一覧の絞り込みに関係なく、手入力を含む全Spotを調べます。境界付近や海岸の候補は特に確認してください。")}</p>
        <button type="button" disabled={busy} onClick={() => run(false)}>{t("変更候補を調べる")}</button>
        <p role="status">{busy ? t("処理中…") : notice}</p>
        {preview && <>
            <p>{t("変更候補 {0} 件 ／ 判定不能 {1} 件（変更なし）", candidates.length, preview.unresolved)}</p>
            {candidates.length > 0 && <fieldset disabled={busy}>
                <button type="button" onClick={() => setSelected(new Set(candidates
                    .filter(c => c.areaCode === 13 && c.hasKmlSource).map(c => c.id)))}>
                    {t("東京都で「出典KML:」の記載がある候補だけ選択")}
                </button>
                <button type="button" onClick={() => setSelected(new Set())}>{t("選択解除")}</button>
                <div style={{maxHeight: "40vh", overflowY: "auto"}}>
                    {candidates.map(c => <label key={c.id} style={{display: "block"}}>
                        <input type="checkbox" checked={selected.has(c.id)} onChange={() => {
                            const next = new Set(selected);
                            if (next.has(c.id)) next.delete(c.id);
                            else next.add(c.id);
                            setSelected(next);
                        }} />
                        {c.name}（{c.latitude}, {c.longitude}）{formatAreaName(c.areaCode, areas)} → {formatAreaName(c.newAreaCode, areas)}
                        {c.hasKmlSource && t("［出典KMLあり］")}
                    </label>)}
                </div>
                <button type="button" disabled={!selected.size} onClick={() => run(true)}>{t("選択した {0} 件を更新", selected.size)}</button>
            </fieldset>}
        </>}
    </details>;
}
