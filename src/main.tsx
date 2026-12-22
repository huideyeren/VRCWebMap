import L from "leaflet";
import "leaflet/dist/leaflet.css";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { toggleFormPanel, type FormPanel } from "./collapsible-panels";
import { createSpotIcon, getCurrentPosition } from "./map-ui";
import { GsiSeamlessPhotoUrl, MapZoomOptions, roundCoordinate } from "./map-controls";
import { getSpotCategoryKey, groupSpotsByArea } from "./spot-regions";
import { getConfirmations, getDefaultSelectedSourceIndexes } from "./kml-transfer";

type LocationCandidate = { name: string; displayName: string; latitude: number; longitude: number };

type SelectSpotOptions = {
    updateUrl?: boolean;
    center?: boolean;
    screen?: string;
};

const TokyoStation = [35.681236, 139.767125];
const DefaultAreaCode = 13;

function App() {
    const mapElementRef = useRef(null);
    const mapRef = useRef(null);
    const markersRef = useRef(new Map());
    const pendingCenterRef = useRef(null);
    const currentUserRef = useRef(null);
    const [spots, setSpots] = useState([]);
    const [selectedSpot, setSelectedSpot] = useState(null);
    const [selectedDetails, setSelectedDetails] = useState(null);
    const [draft, setDraft] = useState(null);
    const [areas, setAreas] = useState([]);
    const [screen, setScreen] = useState("map");
    const [currentUser, setCurrentUser] = useState(null);
    const [developmentApp, setDevelopmentApp] = useState(null);
    const [developmentUsers, setDevelopmentUsers] = useState([]);
    const [message, setMessage] = useState("");
    const [searchQuery, setSearchQuery] = useState("");
    const [submittedSearchQuery, setSubmittedSearchQuery] = useState("");
    const [isSaving, setIsSaving] = useState(false);
    const [isMapBrandVisible, setIsMapBrandVisible] = useState(true);
    const [isLocating, setIsLocating] = useState(false);
    const [candidates, setCandidates] = useState<LocationCandidate[]>([]);
    const [finding, setFinding] = useState(false);
    const searchVersion = useRef(0);
    const spotCount = spots.length;
    const registrantName = getUserDisplayName(currentUser);

    useEffect(() => {
        loadCurrentUser().then(setCurrentUser).catch(() => setCurrentUser(null));
        loadDevelopmentApp().then(setDevelopmentApp).catch(() => setDevelopmentApp(null));
        loadDevelopmentUsers().then(setDevelopmentUsers).catch(() => setDevelopmentUsers([]));
        loadAreas().then(setAreas).catch(() => setAreas([]));
        loadInitialMapState().catch((error) => setMessage(error.message));
    }, []);

    useEffect(() => {
        currentUserRef.current = currentUser;
    }, [currentUser, screen]);

    useEffect(() => {
        if (mapRef.current || !mapElementRef.current) {
            return;
        }

        const map = L.map(mapElementRef.current, {
            zoomControl: false,
            ...MapZoomOptions
        }).setView(TokyoStation, 6);

        const baseLayers = {
            "標準地図": L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
                maxZoom: 19,
                attribution: "&copy; OpenStreetMap contributors"
            }),
            "航空写真（日本周辺のみ）": L.tileLayer(GsiSeamlessPhotoUrl, {
                maxZoom: 18,
                attribution: "地理院タイル"
            })
        };
        baseLayers["標準地図"].addTo(map);
        L.control.layers(baseLayers, undefined, { position: "topright" }).addTo(map);
        L.control.zoom({ position: "topright", zoomInText: "+", zoomOutText: "−" }).addTo(map);
        L.control.scale({ position: "bottomright", imperial: false }).addTo(map);

        map.on("contextmenu", (event) => {
            if (!currentUserRef.current?.hasVRChatDisplayName) {
                setMessage(currentUserRef.current
                    ? "Spot の登録にはVRChat表示名の登録が必要です。"
                    : "Spot の登録にはログインが必要です。");
                return;
            }

            clearCandidates();
            const lat = roundCoordinate(event.latlng.lat);
            const lng = roundCoordinate(event.latlng.lng);
            clearLinkedSpotId();
            setDraft({
                name: "",
                description: "",
                latitude: lat,
                longitude: lng,
                areaCode: DefaultAreaCode
            });
            setSelectedSpot(null);
            setSelectedDetails(null);
            setMessage("右クリックした位置に Spot を登録できます。");
        });

        mapRef.current = map;
        applyPendingCenter();

        return () => {
            map.remove();
            mapRef.current = null;
        };
    }, []);

    useEffect(() => {
        const map = mapRef.current;
        if (!map) {
            return;
        }

        for (const marker of markersRef.current.values()) {
            marker.remove();
        }
        markersRef.current.clear();

        for (const spot of spots) {
            const marker = L.marker([spot.latitude, spot.longitude], {
                icon: createSpotIcon(spot),
                alt: `${spot.name}の地図ピン`
            })
                .addTo(map)
                .bindPopup(`<strong>${escapeHtml(spot.name)}</strong><br>${escapeHtml(spot.description)}`);
            marker.on("click", () => selectSpot(spot));
            markersRef.current.set(spot.id, marker);
        }
    }, [spots]);

    useEffect(() => {
        const map = mapRef.current;
        if (!map || !candidates.length) return;
        const layer = L.layerGroup().addTo(map);
        candidates.forEach((candidate, index) => {
            L.marker([candidate.latitude, candidate.longitude], {
                title: candidate.displayName,
                alt: candidate.displayName,
                zIndexOffset: 1000,
                icon: L.divIcon({
                    className: "spot-div-icon",
                    html: `<span class="spot-pin candidate-pin"><b>${index + 1}</b></span>`,
                    iconSize: [30, 38], iconAnchor: [15, 36]
                })
            }).addTo(layer).on("click", () => chooseCandidate(candidate));
        });
        return () => { layer.remove(); };
    }, [candidates]);

    const panelTitle = useMemo(() => {
        if (screen === "profile") {
            return "プロフィール設定";
        }

        if (draft) {
            return "Spot を登録";
        }

        if (selectedSpot) {
            return selectedSpot.name;
        }

        return candidates.length ? "登録候補" : "Spot 詳細";
    }, [draft, screen, selectedSpot, candidates]);

    async function loadInitialMapState() {
        setMessage("");
        const loaded = await loadSpots();
        setSpots(loaded);

        const linkedSpotId = getLinkedSpotId();
        if (linkedSpotId) {
            try {
                const details = await getSpot(linkedSpotId);
                setSelectedSpot(details.spot);
                setSelectedDetails(details);
                centerMapOnSpot(details.spot);
                return;
            } catch (error) {
                setMessage(`Spot 直リンクの読み込みに失敗しました: ${error.message}`);
            }
        }

        centerMapOnCurrentPosition(false);
    }

    async function refreshSpots() {
        setMessage("");
        const loaded = await loadSpots(submittedSearchQuery);
        setSpots(loaded);
    }

    async function selectSpot(spot, options: SelectSpotOptions = {}) {
        clearCandidates();
        const shouldUpdateUrl = options.updateUrl ?? true;
        const shouldCenter = options.center ?? true;
        const nextScreen = options.screen ?? "map";
        setSelectedSpot(spot);
        setSelectedDetails(null);
        setDraft(null);
        setMessage("");
        setScreen(nextScreen);

        if (shouldUpdateUrl) {
            setLinkedSpotId(spot.id);
        }

        if (shouldCenter) {
            centerMapOnSpot(spot);
        }

        try {
            const details = await getSpot(spot.id);
            setSelectedDetails(details);
        } catch (error) {
            setSelectedDetails(null);
            setMessage(error.message);
        }
    }

    function centerMapOnSpot(spot) {
        centerMap([spot.latitude, spot.longitude], 15);
    }

    async function centerMapOnCurrentPosition(showError = true) {
        if (isLocating) {
            return;
        }

        const version = searchVersion.current;
        setIsLocating(true);
        if (showError) {
            setMessage("");
        }

        try {
            const position = await getCurrentPosition();
            if (version !== searchVersion.current) return;
            centerMap([position.coords.latitude, position.coords.longitude], 13);
        } catch (error) {
            // 初期表示の位置情報は任意。明示ボタンで要求された場合だけ理由を通知します。
            if (showError) {
                setMessage(error.message);
            }
        } finally {
            setIsLocating(false);
        }
    }

    function centerMap(center, zoom) {
        const map = mapRef.current;
        if (!map) {
            pendingCenterRef.current = { center, zoom };
            return;
        }

        map.setView(center, zoom);
    }

    function applyPendingCenter() {
        const pending = pendingCenterRef.current;
        if (!pending || !mapRef.current) {
            return;
        }

        mapRef.current.setView(pending.center, pending.zoom);
        pendingCenterRef.current = null;
    }

    async function reloadSelectedSpot(spotId = selectedSpot?.id) {
        if (!spotId) {
            return;
        }

        const details = await getSpot(spotId);
        setSelectedDetails(details);
        setSelectedSpot(details.spot);
    }

    async function reloadAfterSpotMutation(spotId) {
        const loaded = await loadSpots(submittedSearchQuery);
        setSpots(loaded);

        if (spotId) {
            await reloadSelectedSpot(spotId);
        }
    }

    async function clearDeletedSpot() {
        setSelectedSpot(null);
        setSelectedDetails(null);
        clearLinkedSpotId();
        await refreshSpots();
    }

    async function saveDraft(event) {
        event.preventDefault();
        if (!draft) {
            return;
        }

        if (!currentUser?.hasVRChatDisplayName) {
            setMessage(currentUser
                ? "Spot の登録にはVRChat表示名の登録が必要です。"
                : "Spot の登録にはログインが必要です。");
            return;
        }

        setIsSaving(true);
        setMessage("");

        try {
            const created = await createSpot({
                name: draft.name,
                latitude: roundCoordinate(Number(draft.latitude)),
                longitude: roundCoordinate(Number(draft.longitude)),
                areaCode: Number(draft.areaCode),
                description: draft.description
            });
            const loaded = await loadSpots(submittedSearchQuery);
            setSpots(loaded);
            setDraft(null);
            setSelectedSpot(created);
            await selectSpot(created);
        } catch (error) {
            setMessage(error.message);
        } finally {
            setIsSaving(false);
        }
    }

    function clearCandidates() {
        searchVersion.current++;
        setCandidates([]);
        setFinding(false);
    }

    function chooseCandidate(candidate: LocationCandidate) {
        if (!currentUserRef.current?.hasVRChatDisplayName) return;
        clearCandidates();
        clearLinkedSpotId();
        setSelectedSpot(null);
        setSelectedDetails(null);
        setScreen("map");
        centerMap([candidate.latitude, candidate.longitude], 17);
        setDraft({
            name: candidate.name, description: "", areaCode: "",
            latitude: roundCoordinate(candidate.latitude),
            longitude: roundCoordinate(candidate.longitude)
        });
        setMessage("登録前に位置と都道府県・地域を確認してください。");
    }

    async function findCandidates() {
        const query = searchQuery.trim();
        if (!query || finding || !currentUser?.hasVRChatDisplayName) return;
        clearCandidates();
        const version = searchVersion.current;
        setFinding(true);
        setMessage("");
        setScreen("map");
        setIsMapBrandVisible(false);
        try {
            const [body, allSpots] = await Promise.all([
                postJson("/locations/search", { query }),
                submittedSearchQuery ? loadSpots() : Promise.resolve(null)
            ]);
            if (version !== searchVersion.current) return;
            const results: LocationCandidate[] = unwrap(body).candidates;
            if (allSpots) setSpots(allSpots);
            setSubmittedSearchQuery("");
            setSelectedSpot(null);
            setSelectedDetails(null);
            clearLinkedSpotId();
            setCandidates(results);
            if (results.length) {
                mapRef.current?.fitBounds(results.map(c => [c.latitude, c.longitude]), {
                    padding: [42, 60], maxZoom: 17
                });
                setMessage("赤いピンまたは一覧から登録する位置を選んでください。");
            } else {
                setMessage("候補地が見つかりません。市区町村名を加えて検索するか、地図を右クリックしてください。");
            }
        } catch (error) {
            if (version === searchVersion.current) setMessage(error.message);
        } finally {
            if (version === searchVersion.current) setFinding(false);
        }
    }

    async function searchSpots(event) {
        clearCandidates();
        const version = searchVersion.current;
        event.preventDefault();
        setMessage("");
        setDraft(null);
        setSelectedSpot(null);
        setSelectedDetails(null);
        clearLinkedSpotId();

        try {
            const loaded = await loadSpots(searchQuery);
            if (version !== searchVersion.current) return;
            setSpots(loaded);
            setSubmittedSearchQuery(searchQuery.trim());
            if (searchQuery.trim() && loaded.length === 0) {
                setMessage("検索条件に一致する Spot は見つかりませんでした。");
            }
        } catch (error) {
            setMessage(error.message);
        }
    }

    async function clearSearch() {
        clearCandidates();
        const version = searchVersion.current;
        setSearchQuery("");
        setMessage("");
        setDraft(null);
        setSelectedSpot(null);
        setSelectedDetails(null);
        clearLinkedSpotId();

        try {
            const loaded = await loadSpots();
            if (version !== searchVersion.current) return;
            setSpots(loaded);
            setSubmittedSearchQuery("");
        } catch (error) {
            setMessage(error.message);
        }
    }

    async function logout() {
        clearCandidates();
        setMessage("");

        try {
            await postJson("/auth/logout", {});
            setCurrentUser(null);
            setDraft(null);
            setScreen("map");
            setMessage("ログアウトしました。");
        } catch (error) {
            setMessage(error.message);
        }
    }

    function openProfileScreen() {
        clearCandidates();
        if (!currentUser) {
            return;
        }

        setDraft(null);
        setScreen("profile");
        setMessage("");
    }

    return React.createElement("div", { className: "app-shell" },
        React.createElement("nav", { className: "top-menu" },
            React.createElement("div", null,
                React.createElement("p", { className: "eyebrow" }, "VRC Web Map"),
                React.createElement("strong", null, "Map Console")
            ),
            React.createElement(SearchPanel, {
                query: searchQuery,
                resultCount: spotCount,
                onChange: value => {
                    if (finding || candidates.length) {
                        clearCandidates();
                        setMessage("");
                    }
                    setSearchQuery(value);
                },
                onFind: findCandidates,
                canRegister: Boolean(currentUser?.hasVRChatDisplayName) && !draft,
                finding,
                candidateCount: candidates.length,
                hasFilter: Boolean(submittedSearchQuery),
                onSubmit: searchSpots,
                onClear: clearSearch,
                compact: true
            }),
            React.createElement("div", { className: "top-menu-controls" },
                currentUser ? React.createElement("span", { className: "user-chip" }, getUserDisplayName(currentUser)) : null,
                React.createElement("details", { className: "hamburger-menu" },
                    React.createElement("summary", { "aria-label": "メニューを開く" },
                        React.createElement("span", { className: "hamburger-icon", "aria-hidden": "true" },
                            React.createElement("span", null),
                            React.createElement("span", null),
                            React.createElement("span", null)
                        ),
                        React.createElement("span", null, "メニュー")
                    ),
                    React.createElement("div", { className: "menu-panel" },
                        React.createElement("a", { className: "menu-button secondary", href: "/guide.html" }, "使い方"),
                        React.createElement("a", { className: "menu-button secondary", href: "/terms.html" }, "利用規約"),
                        React.createElement("a", { className: "menu-button secondary", href: "/privacy.html" }, "プライバシーポリシー"),
                        React.createElement("hr", null),
                        currentUser
                            ? React.createElement(React.Fragment, null,
                                React.createElement("button", {
                                    type: "button",
                                    className: screen === "profile" ? "" : "secondary",
                                    onClick: openProfileScreen
                                }, "プロフィール設定"),
                                currentUser.isAdmin ? React.createElement("a", {
                                    className: "menu-button secondary",
                                    href: "/admin.html"
                                }, "管理用画面") : null,
                                React.createElement("button", {
                                    type: "button",
                                    className: "secondary",
                                    onClick: logout
                                }, "ログアウト")
                            )
                            : React.createElement(React.Fragment, null,
                                React.createElement("a", { className: "menu-button", href: "/auth/discord/login" }, "Discord ログイン"),
                                developmentUsers.map((user) =>
                                    React.createElement("a", {
                                        key: user.userId,
                                        className: user.isAdmin ? "menu-button" : "menu-button secondary",
                                        href: user.loginUrl
                                    }, user.isAdmin ? "開発: 管理者" : "開発: 一般")
                                )
                            ),
                        developmentApp ? React.createElement(React.Fragment, null,
                            React.createElement("hr", null),
                            React.createElement("a", {
                                className: "menu-button secondary",
                                href: developmentApp.swaggerUrl,
                                target: "_blank",
                                rel: "noopener noreferrer"
                            }, "Swagger")
                        ) : null,
                        React.createElement("hr", null),
                        React.createElement("a", {
                            className: "menu-button",
                            href: "/portal.html"
                        }, "Portal JSON")
                    )
                )
            )
        ),
        React.createElement("section", { className: "map-frame" },
            isMapBrandVisible ? React.createElement("div", { className: "map-brand" },
                React.createElement("button", {
                    type: "button",
                    className: "map-brand-close",
                    "aria-label": "Spot Atlasの案内を閉じる",
                    onClick: () => setIsMapBrandVisible(false)
                }, "×"),
                React.createElement("p", { className: "eyebrow" }, "VRC Web Map"),
                React.createElement("h1", null, "Spot Atlas"),
                React.createElement("p", { className: "hint" }, "地図を右クリックして Spot を登録。marker をクリックすると右ペインに詳細を表示します。")
            ) : null,
            React.createElement("button", {
                type: "button",
                className: "map-location-button",
                disabled: isLocating,
                onClick: () => centerMapOnCurrentPosition(true)
            }, isLocating ? "現在地を取得中…" : "現在地に戻る"),
            React.createElement("div", { className: "map-legend", "aria-label": "地図ピンの色" },
                React.createElement("span", null, React.createElement("i", { className: "legend-dot default" }), "通常Spot"),
                React.createElement("span", null, React.createElement("i", { className: "legend-dot place" }), "施設情報あり"),
                React.createElement("span", null, React.createElement("i", { className: "legend-dot world" }), "VRChatワールドあり")
            ),
            React.createElement("div", { id: "map", ref: mapElementRef, "aria-label": "Spot map" })
        ),
        React.createElement("aside", { className: "side-panel" },
            React.createElement("header", { className: "panel-header" },
                React.createElement("p", { className: "eyebrow" }, `${spotCount} spots`),
                React.createElement("h2", null, panelTitle),
                React.createElement("p", { className: "meta" }, currentUser ? `ログイン中: ${getUserDisplayName(currentUser)}` : "未ログイン: 書き込みにはログインが必要です。")
            ),
            React.createElement("div", { className: "panel-body" },
                message ? React.createElement("p", { className: "notice", role: "status" }, message) : null,
                screen === "profile" ? React.createElement(ProfileSettings, {
                    currentUser,
                    onUpdated: async () => {
                        const user = await loadCurrentUser();
                        setCurrentUser(user);
                        setScreen("map");
                        setMessage("VRChat表示名を保存しました。");
                    },
                    onCancel: () => setScreen("map"),
                    onMessage: setMessage
                }) : null,
                screen !== "profile" && draft ? React.createElement(SpotForm, {
                    draft,
                    areas,
                    isSaving,
                    onChange: setDraft,
                    onUseMapCenter: () => {
                        const center = mapRef.current?.getCenter();
                        if (!center) {
                            setMessage("地図の準備が完了してからお試しください。");
                            return;
                        }

                        setDraft((current) => current && {
                            ...current,
                            latitude: roundCoordinate(center.lat),
                            longitude: roundCoordinate(center.lng)
                        });
                    },
                    onSubmit: saveDraft,
                    onCancel: () => {
                        setDraft(null);
                        setMessage("");
                    }
                }) : null,
                screen !== "profile" && !draft && selectedSpot ? React.createElement(SpotDetails, {
                    spot: selectedSpot,
                    details: selectedDetails,
                    areas,
                    currentUser,
                    registrantName,
                    onCreated: async (spotId) => {
                        await reloadSelectedSpot(spotId);
                        await refreshSpots();
                    },
                    onSpotUpdated: reloadAfterSpotMutation,
                    onSpotDeleted: clearDeletedSpot,
                    onMessage: setMessage
                }) : null,
                candidates.length > 0 ? React.createElement("ol", { className: "candidate-list" },
                    candidates.map((candidate, index) => React.createElement("li", { key: index },
                        React.createElement("button", {
                            type: "button", onClick: () => chooseCandidate(candidate)
                        }, candidate.displayName)
                    ))
                ) : null,
                screen !== "profile" && !draft && !selectedSpot && !candidates.length ? React.createElement(EmptyState, {
                    onReload: refreshSpots,
                    currentUser,
                    onOpenProfile: openProfileScreen
                }) : null,
                screen !== "profile" ? React.createElement(SpotList, {
                    spots,
                    areas,
                    selectedSpotId: selectedSpot?.id,
                    resetKey: submittedSearchQuery,
                    onSelect: selectSpot
                }) : null,
                screen !== "profile" && !draft && !selectedSpot ? React.createElement(KmlTransferPanel, {
                    areas,
                    spots,
                    currentUser,
                    onImported: refreshSpots,
                    onMessage: setMessage
                }) : null
            )
        )
    );
}

function AdminScreen({ spots, selectedSpot, selectedDetails, areas, currentUser, onSelectSpot, onChanged, onDeleted, onBack, onReload, onMessage }) {
    if (!currentUser?.isAdmin) {
        return React.createElement("section", { className: "card" },
            React.createElement("h3", null, "管理用画面"),
            React.createElement("p", { className: "meta" }, "管理用画面を開くには管理者ログインが必要です。")
        );
    }

    const worlds = selectedDetails?.vrChatWorlds ?? [];
    const placeInfos = selectedDetails?.placeInfos ?? [];
    const webLinks = selectedDetails?.webLinks ?? [];
    const comments = selectedDetails?.comments ?? [];

    return React.createElement("section", { className: "admin-screen" },
        React.createElement("div", { className: "actions" },
            React.createElement("button", { type: "button", className: "secondary", onClick: onBack }, "通常画面へ戻る"),
            React.createElement("button", { type: "button", className: "secondary", onClick: onReload }, "Spot を再読み込み")
        ),
        React.createElement("div", { className: "admin-card" },
            React.createElement("h4", null, "管理対象 Spot"),
            spots.length === 0
                ? React.createElement("p", { className: "meta" }, "登録済み Spot はありません。")
                : React.createElement("div", { className: "related-list" }, spots.map((spot) =>
                    React.createElement("button", {
                        key: spot.id,
                        type: "button",
                        className: spot.id === selectedSpot?.id ? "" : "secondary",
                        onClick: () => onSelectSpot(spot)
                    }, `${spot.name} / ${formatAreaName(spot.areaCode, areas)}`)
                ))
        ),
        selectedSpot
            ? selectedDetails
                ? React.createElement(AdminPanel, {
                    spot: selectedDetails.spot,
                    worlds,
                    placeInfos,
                    webLinks,
                    comments,
                    areas,
                    currentUser,
                    onChanged,
                    onDeleted,
                    onMessage
                })
                : React.createElement("p", { className: "meta" }, "Spot 詳細を読み込み中です。")
            : React.createElement("p", { className: "meta" }, "編集する Spot を選択してください。")
    );
}

export function KmlTransferPanel({ areas, spots, currentUser, onImported, onMessage }) {
    const [file, setFile] = useState(null);
    const [defaultAreaCode, setDefaultAreaCode] = useState(DefaultAreaCode);
    const [preview, setPreview] = useState(null);
    const [selectedSourceIndexes, setSelectedSourceIndexes] = useState(() => new Set<number>());
    const [selectedSpotIds, setSelectedSpotIds] = useState(() => new Set<string>());
    const [isPreviewing, setIsPreviewing] = useState(false);
    const [isImporting, setIsImporting] = useState(false);
    const [isExporting, setIsExporting] = useState(false);

    const candidateCount = preview?.items?.length ?? 0;
    const areAllSpotExportsSelected = spots.length > 0 && spots.every((spot) => selectedSpotIds.has(spot.id));

    async function buildPayload() {
        if (!file) {
            throw new Error("KML または KMZ ファイルを選択してください。");
        }

        return {
            fileName: file.name,
            contentBase64: await readFileAsBase64(file),
            defaultAreaCode: Number(defaultAreaCode)
        };
    }

    async function previewFile(event) {
        event.preventDefault();
        setIsPreviewing(true);
        setPreview(null);
        onMessage("");

        try {
            const nextPreview = await previewKmlImport(await buildPayload());
            setPreview(nextPreview);
            setSelectedSourceIndexes(new Set(getDefaultSelectedSourceIndexes(nextPreview.items ?? [])));
            onMessage(`${nextPreview.items?.length ?? 0} 件の Spot 候補を読み込みました。`);
        } catch (error) {
            onMessage(error.message);
        } finally {
            setIsPreviewing(false);
        }
    }

    async function importFile() {
        setIsImporting(true);
        onMessage("");

        try {
            const payload = await buildPayload();
            const result = await importKmlSpots({
                ...payload,
                selectedSourceIndexes: [...selectedSourceIndexes],
                confirmations: getConfirmations(preview?.items ?? [], selectedSourceIndexes)
            });

            if (result.reconfirmationRequiredItems?.length) {
                const refreshedPreview = await previewKmlImport(payload);
                setPreview(refreshedPreview);
                setSelectedSourceIndexes(new Set());
                onMessage("近くにSpotが追加されています。候補を確認し、必要なものだけもう一度選択してください。");
                return;
            }

            setPreview(null);
            setFile(null);
            setSelectedSourceIndexes(new Set());
            await onImported();
            onMessage(`${result.spots?.length ?? 0} 件の Spot を import しました。`);
        } catch (error) {
            onMessage(error.message);
        } finally {
            setIsImporting(false);
        }
    }

    function toggleCandidate(sourceIndex) {
        setSelectedSourceIndexes((current) => {
            const next = new Set(current);
            if (next.has(sourceIndex)) {
                next.delete(sourceIndex);
            } else {
                next.add(sourceIndex);
            }
            return next;
        });
    }

    function toggleSpotForExport(spotId) {
        setSelectedSpotIds((current) => {
            const next = new Set(current);
            if (next.has(spotId)) {
                next.delete(spotId);
            } else {
                next.add(spotId);
            }
            return next;
        });
    }

    function selectAllSpotExports() {
        setSelectedSpotIds(new Set(spots.map(spot => spot.id)));
    }

    function clearSpotExportSelection() {
        setSelectedSpotIds(new Set());
    }

    async function exportSelected() {
        if (selectedSpotIds.size === 0) {
            onMessage("出力するSpotを選択してください。");
            return;
        }

        setIsExporting(true);
        onMessage("");
        try {
            const result = await exportKmlSpots({
                spotIds: [...selectedSpotIds],
                publicBaseUrl: window.location.origin
            });
            downloadText(result.content, result.fileName, "application/vnd.google-earth.kml+xml");
            onMessage(`${selectedSpotIds.size} 件の Spot をKMLとして出力しました。`);
        } catch (error) {
            onMessage(error.message);
        } finally {
            setIsExporting(false);
        }
    }

    return React.createElement("details", { className: "admin-card kml-import-panel kml-transfer-panel" },
        React.createElement("summary", null, "KMLで移行・出力"),
        React.createElement("div", { className: "kml-transfer-content" },
        React.createElement("p", { className: "meta" }, "Google My Maps とuMapで使えるKML形式です。OSMへ自動投稿はせず、必要なら出力したKMLをuMapなどで利用します。"),
        React.createElement("section", { className: "kml-transfer-section" },
            React.createElement("h4", null, "選択してKMLを出力"),
            React.createElement("p", { className: "meta" }, "出力データには出典、登録者名、元Spotへのリンクを含めます。"),
            spots.length === 0 ? React.createElement("p", { className: "meta" }, "出力できるSpotはまだありません。") : React.createElement("div", { className: "kml-export-list" }, spots.map((spot) =>
                React.createElement("label", { key: spot.id, className: "kml-choice" },
                    React.createElement("input", {
                        type: "checkbox",
                        checked: selectedSpotIds.has(spot.id),
                        onChange: () => toggleSpotForExport(spot.id)
                    }),
                    `${spot.name} / ${formatAreaName(spot.areaCode, areas)}`
                )
            )),
            React.createElement("div", { className: "actions" },
                React.createElement("button", { type: "button", className: "secondary", disabled: isExporting || areAllSpotExportsSelected, onClick: selectAllSpotExports }, "全選択"),
                React.createElement("button", { type: "button", className: "secondary", disabled: isExporting || selectedSpotIds.size === 0, onClick: clearSpotExportSelection }, "選択をクリア"),
                React.createElement("button", { type: "button", disabled: isExporting || selectedSpotIds.size === 0, onClick: exportSelected }, isExporting ? "出力中..." : `選択した ${selectedSpotIds.size} 件を出力`)
            )
        ),
        currentUser?.hasVRChatDisplayName ? React.createElement("form", { className: "kml-transfer-section", onSubmit: previewFile },
            React.createElement("h4", null, "KML/KMZをSpotとして取り込む"),
            React.createElement("p", { className: "meta" }, "Point PlacemarkをSpot候補として読み込みます。既存Spotから50m以内の候補は、重複の可能性があるため初期状態では選択しません。"),
        React.createElement("label", null,
            "KML/KMZ ファイル",
            React.createElement("input", {
                type: "file",
                accept: ".kml,.kmz,application/vnd.google-earth.kml+xml,application/vnd.google-earth.kmz",
                onChange: (event) => {
                    setFile(event.target.files?.[0] ?? null);
                    setPreview(null);
                    setSelectedSourceIndexes(new Set());
                }
            })
        ),
        React.createElement("label", null,
            "既定エリア",
            React.createElement("select", {
                value: defaultAreaCode,
                onChange: (event) => {
                    setDefaultAreaCode(Number(event.target.value));
                    setPreview(null);
                    setSelectedSourceIndexes(new Set());
                }
            } as React.SelectHTMLAttributes<HTMLSelectElement>,
                areas.map((area) => React.createElement("option", { key: area.areaCode, value: area.areaCode }, area.areaName))
            )
        ),
        React.createElement("div", { className: "actions" },
            React.createElement("button", { type: "submit", disabled: isPreviewing || isImporting }, isPreviewing ? "解析中..." : "Preview"),
            React.createElement("button", { type: "button", className: "secondary", onClick: importFile, disabled: isPreviewing || isImporting || selectedSourceIndexes.size === 0 }, isImporting ? "Import 中..." : `選択した ${selectedSourceIndexes.size} 件をImport`)
        ),
        preview ? React.createElement("div", { className: "kml-preview" },
            React.createElement("p", { className: "meta" }, `候補: ${candidateCount} 件 / 未対応 Placemark: ${preview.unsupportedPlacemarkCount ?? 0} 件`),
            preview.warnings?.length ? React.createElement("ul", { className: "warning-list" },
                preview.warnings.map((warning, index) => React.createElement("li", { key: index }, warning))
            ) : null,
            candidateCount === 0
                ? React.createElement("p", { className: "meta" }, "import 可能な Point Placemark はありません。")
                : React.createElement("div", { className: "related-list" }, preview.items.map((item) =>
                    React.createElement("label", { key: item.sourceIndex, className: "related-item kml-candidate" },
                        React.createElement("input", {
                            type: "checkbox",
                            checked: selectedSourceIndexes.has(item.sourceIndex),
                            onChange: () => toggleCandidate(item.sourceIndex)
                        }),
                        React.createElement("span", null,
                        React.createElement("strong", null, item.name),
                        React.createElement("p", { className: "meta" }, `${formatCoordinate(item.latitude)}, ${formatCoordinate(item.longitude)} / ${formatAreaName(item.areaCode, areas)}`),
                        item.nearbySpots?.length ? React.createElement("p", { className: "meta" }, `近くの既存Spot: ${item.nearbySpots.map((spot) => `${spot.name}（${Math.round(spot.distanceMeters)}m）`).join("、")}。追加する場合はチェックしてください。`) : null,
                        item.warnings?.length ? React.createElement("ul", { className: "warning-list" },
                            item.warnings.map((warning, warningIndex) => React.createElement("li", { key: warningIndex }, warning))
                        ) : null)
                    )
                )),
        ) : null
        ) : React.createElement("p", { className: "meta" }, currentUser ? "KMLの取り込みには、先にVRChat表示名を登録してください。" : "KMLの取り込みには、ログインしてVRChat表示名を登録してください。")
        )
    );
}

function SpotForm({ draft, areas, isSaving, onChange, onUseMapCenter = null, onSubmit, onCancel, submitLabel = "Spot を登録" }) {
    const update = (key) => (event) => onChange({ ...draft, [key]: event.target.value });
    const roundOnBlur = (key: "latitude" | "longitude") => (event: React.FocusEvent<HTMLInputElement>) => {
        const input = event.currentTarget;
        if (input.value && input.validity.valid) {
            onChange({ ...draft, [key]: roundCoordinate(input.valueAsNumber) });
        }
    };
    const selectedAreaCode = Number(draft.areaCode);
    const hasSelectedArea = areas.some((area) => area.areaCode === selectedAreaCode);

    return React.createElement("form", { className: "card form-grid", onSubmit },
        React.createElement("label", null,
            "Spot 名",
            React.createElement("input", {
                value: draft.name,
                onChange: update("name"),
                required: true,
                maxLength: 200,
                placeholder: "例: 秋葉原イベント会場"
            })
        ),
        React.createElement("label", null,
            "説明 Markdown",
            React.createElement("textarea", {
                value: draft.description,
                onChange: update("description"),
                required: true,
                rows: 4,
                placeholder: "例: ## 見出し\n- VRChat ワールド\n- 飲食店情報"
            })
        ),
        React.createElement("div", { className: "two-column" },
            React.createElement("label", null,
                "緯度",
                React.createElement("input", {
                    type: "number",
                    step: "any",
                    min: "-90",
                    max: "90",
                    value: draft.latitude,
                    onChange: update("latitude"),
                    onBlur: roundOnBlur("latitude"),
                    required: true
                })
            ),
            React.createElement("label", null,
                "経度",
                React.createElement("input", {
                    type: "number",
                    step: "any",
                    min: "-180",
                    max: "180",
                    value: draft.longitude,
                    onChange: update("longitude"),
                    onBlur: roundOnBlur("longitude"),
                    required: true
                })
            )
        ),
        React.createElement("label", null,
            "都道府県/地域",
            React.createElement("select", {
                value: draft.areaCode,
                onChange: update("areaCode"),
                required: true
            },
                draft.areaCode === "" ? React.createElement("option", { value: "", disabled: true }, "地域を選択してください") : !hasSelectedArea
                    ? React.createElement("option", { value: draft.areaCode }, formatAreaName(draft.areaCode, areas))
                    : null,
                areas.map((area) => React.createElement("option", { key: area.areaCode, value: area.areaCode }, area.areaName))
            )
        ),
        React.createElement("div", { className: "actions" },
            onUseMapCenter ? React.createElement("button", { type: "button", className: "secondary", onClick: onUseMapCenter }, "地図中心を座標に反映") : null,
            React.createElement("button", { type: "submit", disabled: isSaving }, isSaving ? "保存中..." : submitLabel),
            React.createElement("button", { type: "button", className: "secondary", onClick: onCancel }, "キャンセル")
        )
    );
}

function SpotDetails({ spot, details, areas, currentUser, registrantName, onCreated, onSpotUpdated, onSpotDeleted, onMessage }) {
    const worlds = details?.vrChatWorlds ?? [];
    const placeInfos = details?.placeInfos ?? [];
    const webLinks = details?.webLinks ?? [];
    const comments = details?.comments ?? [];
    const [activeFormPanel, setActiveFormPanel] = useState<FormPanel | null>(null);
    const canShowEdit = currentUser?.hasVRChatDisplayName &&
        canEditSelectedDetails(currentUser, spot, worlds, placeInfos, webLinks, comments);

    useEffect(() => {
        setActiveFormPanel(null);
    }, [spot.id]);

    function togglePanel(panel: FormPanel) {
        setActiveFormPanel((current) => toggleFormPanel(current, panel));
    }

    return React.createElement("section", { className: "card" },
        React.createElement("h3", null, spot.name),
        renderMarkdown(spot.description),
        React.createElement("p", { className: "meta" }, `座標: ${formatCoordinate(spot.latitude)}, ${formatCoordinate(spot.longitude)}`),
        React.createElement("p", { className: "meta" }, `地域: ${formatAreaName(spot.areaCode, areas)}`),
        currentUser?.hasVRChatDisplayName
            ? React.createElement("div", {
                key: spot.id,
                className: "spot-form-accordions"
            },
                React.createElement(CollapsiblePanel, {
                    title: "情報を追加",
                    open: activeFormPanel === "add",
                    onToggle: () => togglePanel("add"),
                    contentId: `spot-add-${spot.id}`
                }, React.createElement(AddContentForms, {
                    spot,
                    registrantName,
                    onCreated,
                    onSaved: () => setActiveFormPanel(null),
                    onMessage
                })),
                canShowEdit ? React.createElement(CollapsiblePanel, {
                    title: currentUser.isAdmin ? "管理者編集" : "登録者編集",
                    open: activeFormPanel === "edit",
                    onToggle: () => togglePanel("edit"),
                    contentId: `spot-edit-${spot.id}`
                }, React.createElement(AdminPanel, {
                    spot,
                    worlds,
                    placeInfos,
                    webLinks,
                    comments,
                    areas,
                    currentUser,
                    onChanged: onSpotUpdated,
                    onDeleted: onSpotDeleted,
                    onSaved: () => setActiveFormPanel(null),
                    onMessage
                })) : null
            )
            : currentUser
                ? React.createElement(ProfileRequiredNotice)
                : React.createElement(LoginRequiredNotice),
        React.createElement(RelatedSection, { title: "VRChat Worlds", items: worlds, render: renderWorld }),
        React.createElement(RelatedSection, { title: "Place Infos", items: placeInfos, render: renderPlaceInfo }),
        React.createElement(RelatedSection, { title: "Web Links", items: webLinks, render: renderWebLink }),
        React.createElement(RelatedSection, { title: "Comments", items: comments, render: renderComment })
    );
}

function CollapsiblePanel({
    title,
    open,
    onToggle,
    contentId,
    children
}: {
    title: string;
    open: boolean;
    onToggle: () => void;
    contentId: string;
    children?: React.ReactNode;
}) {
    return React.createElement("section", { className: "collapsible-form-panel" },
        React.createElement("button", {
            type: "button",
            className: "collapsible-form-heading",
            "aria-expanded": open,
            "aria-controls": contentId,
            onClick: onToggle
        },
            React.createElement("span", null, title),
            React.createElement("span", { className: "collapsible-form-chevron", "aria-hidden": "true" }, open ? "⌄" : "›")
        ),
        React.createElement("div", {
            id: contentId,
            className: "collapsible-form-content",
            hidden: !open
        }, children)
    );
}

function LoginRequiredNotice() {
    return React.createElement("div", { className: "content-form" },
        React.createElement("p", { className: "meta" }, "関連情報の追加にはログインが必要です。"),
        React.createElement("a", { className: "menu-button", href: "/auth/discord/login" }, "Discord ログイン")
    );
}

function ProfileRequiredNotice() {
    return React.createElement("div", { className: "content-form" },
        React.createElement("strong", null, "VRChat表示名を登録してください"),
        React.createElement("p", { className: "meta" }, "投稿・編集を行う前に、メニューの「プロフィール設定」からVRChatのDisplay Nameを登録してください。")
    );
}

function ProfileSettings({ currentUser, onUpdated, onCancel, onMessage }) {
    const [displayName, setDisplayName] = useState(currentUser?.vrChatDisplayName ?? "");
    const [isSaving, setIsSaving] = useState(false);

    async function submit(event) {
        event.preventDefault();
        setIsSaving(true);
        onMessage("");

        try {
            await postJson("/users/profile", { vrChatDisplayName: displayName });
            await onUpdated();
        } catch (error) {
            onMessage(error.message);
        } finally {
            setIsSaving(false);
        }
    }

    return React.createElement("section", { className: "card profile-settings" },
        React.createElement("p", { className: "eyebrow" }, "Public identity"),
        React.createElement("h3", null, "VRChat表示名"),
        React.createElement("p", { className: "meta" }, `Discord: ${currentUser?.username ?? ""}`),
        React.createElement("p", { className: "meta" }, "VRChat内で頭上に表示されるDisplay Nameを入力してください。4〜15文字で、他の利用者と同じ名前は登録できません。"),
        React.createElement("form", { className: "form-grid", onSubmit: submit },
            React.createElement("label", null,
                "VRChat Display Name",
                React.createElement("input", {
                    value: displayName,
                    minLength: 4,
                    maxLength: 15,
                    required: true,
                    autoComplete: "off",
                    onChange: (event) => setDisplayName(event.target.value)
                })
            ),
            React.createElement("div", { className: "actions" },
                React.createElement("button", { type: "submit", disabled: isSaving }, isSaving ? "保存中..." : "表示名を保存"),
                React.createElement("button", { type: "button", className: "secondary", onClick: onCancel }, "戻る")
            )
        )
    );
}

function RelatedSection({ title, items, render }) {
    return React.createElement("div", { className: "related-list" },
        React.createElement("h3", null, title),
        items.length === 0
            ? React.createElement("p", { className: "meta" }, "まだ登録されていません。")
            : items.map((item) => React.createElement("div", { key: item.id, className: "related-item" }, render(item)))
    );
}

function getUserDisplayName(user) {
    return user?.vrChatDisplayName ?? user?.displayName ?? user?.username ?? "";
}

function canEditItem(item) {
    // 所有者IDをブラウザへ公開せず、サーバーが最新の認証状態から判定した結果だけを利用します。
    return item?.canEdit === true;
}

function editableItems(items) {
    return items.filter(canEditItem);
}

function canEditSelectedDetails(user, spot, worlds, placeInfos, webLinks, comments) {
    return Boolean(user && (
        canEditItem(spot) ||
        worlds.some(canEditItem) ||
        placeInfos.some(canEditItem) ||
        webLinks.some(canEditItem) ||
        comments.some(canEditItem)
    ));
}

function AddContentForms({ spot, registrantName, onCreated, onSaved, onMessage }) {
    const [kind, setKind] = useState("world");
    const [isSaving, setIsSaving] = useState(false);
    const [world, setWorld] = useState(createEmptyWorld());
    const [placeInfo, setPlaceInfo] = useState(createEmptyPlaceInfo());
    const [webLink, setWebLink] = useState(createEmptyWebLink());
    const [comment, setComment] = useState("");

    async function submit(event) {
        event.preventDefault();
        setIsSaving(true);
        onMessage("");

        try {
            if (kind === "world") {
                await createVRChatWorld({
                    spotId: spot.id,
                    vrChatWorldId: normalizeWorldId(world.vrChatWorldId),
                    name: world.name,
                    recommendedCapacity: Number(world.recommendedCapacity),
                    capacity: Number(world.capacity),
                    description: world.description,
                    pc: world.pc,
                    android: world.android,
                    ios: world.ios,
                    isPrivate: world.isPrivate
                });
                setWorld(createEmptyWorld());
            } else if (kind === "placeInfo") {
                await createPlaceInfo({
                    spotId: spot.id,
                    name: placeInfo.name,
                    address: placeInfo.address,
                    businessInformation: placeInfo.businessInformation
                });
                setPlaceInfo(createEmptyPlaceInfo());
            } else if (kind === "webLink") {
                await createWebLink({
                    spotId: spot.id,
                    siteName: webLink.siteName,
                    url: webLink.url
                });
                setWebLink(createEmptyWebLink());
            } else {
                await createComment({
                    spotId: spot.id,
                    comments: comment
                });
                setComment("");
            }

            await onCreated(spot.id);
            onSaved();
            onMessage("追加しました。");
        } catch (error) {
            onMessage(error.message);
        } finally {
            setIsSaving(false);
        }
    }

    return React.createElement("form", { className: "content-form", onSubmit: submit },
        React.createElement("div", { className: "segmented" },
            React.createElement("button", { type: "button", className: kind === "world" ? "" : "secondary", onClick: () => setKind("world") }, "VRChat World"),
            React.createElement("button", { type: "button", className: kind === "placeInfo" ? "" : "secondary", onClick: () => setKind("placeInfo") }, "場所情報"),
            React.createElement("button", { type: "button", className: kind === "webLink" ? "" : "secondary", onClick: () => setKind("webLink") }, "Webリンク"),
            React.createElement("button", { type: "button", className: kind === "comment" ? "" : "secondary", onClick: () => setKind("comment") }, "コメント")
        ),
        kind === "world" ? React.createElement(WorldFields, { value: world, onChange: setWorld }) : null,
        kind === "placeInfo" ? React.createElement(PlaceInfoFields, { value: placeInfo, onChange: setPlaceInfo }) : null,
        kind === "webLink" ? React.createElement(WebLinkFields, { value: webLink, onChange: setWebLink }) : null,
        kind === "comment" ? React.createElement(CommentFields, { value: comment, onChange: setComment }) : null,
        React.createElement("p", { className: "meta" }, `追加ユーザー: ${registrantName}`),
        React.createElement("button", { type: "submit", disabled: isSaving }, isSaving ? "追加中..." : "右ペインに追加")
    );
}

export function AdminPanel({ spot, worlds, placeInfos, webLinks, comments, areas, currentUser, onChanged, onDeleted, onSaved = () => {}, onMessage }) {
    const canDelete = currentUser.isAdmin;
    const editableWorlds = editableItems(worlds);
    const editablePlaceInfos = editableItems(placeInfos);
    const editableWebLinks = editableItems(webLinks);
    const editableComments = editableItems(comments);

    return React.createElement("section", { className: "admin-panel" },
        React.createElement("p", { className: "eyebrow" }, currentUser.isAdmin ? "Admin edit" : "Owner edit"),
        React.createElement("h3", null, currentUser.isAdmin ? "管理者編集" : "登録者編集"),
        React.createElement("p", { className: "meta" }, currentUser.isAdmin
            ? "管理者として Spot と関連データを編集・削除できます。"
            : "あなたが登録した Spot と関連データを編集できます。削除は管理者のみ可能です。"),
        canEditItem(spot) ? React.createElement(AdminSpotEditor, { spot, areas, canDelete, onChanged, onDeleted, onSaved, onMessage }) : null,
        React.createElement(AdminWorldSection, { items: editableWorlds, canDelete, onChanged: () => onChanged(spot.id), onSaved, onMessage }),
        React.createElement(AdminPlaceInfoSection, { items: editablePlaceInfos, canDelete, onChanged: () => onChanged(spot.id), onSaved, onMessage }),
        React.createElement(AdminWebLinkSection, { items: editableWebLinks, canDelete, onChanged: () => onChanged(spot.id), onSaved, onMessage }),
        React.createElement(AdminCommentSection, { items: editableComments, canDelete, onChanged: () => onChanged(spot.id), onSaved, onMessage })
    );
}

function AdminSpotEditor({ spot, areas, canDelete, onChanged, onDeleted, onSaved, onMessage }) {
    const [draft, setDraft] = useState(createSpotDraft(spot));
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        setDraft(createSpotDraft(spot));
    }, [spot]);

    async function submit(event) {
        event.preventDefault();
        setIsSaving(true);
        onMessage("");

        try {
            const updated = await updateSpot({
                id: spot.id,
                name: draft.name,
                latitude: roundCoordinate(Number(draft.latitude)),
                longitude: roundCoordinate(Number(draft.longitude)),
                areaCode: Number(draft.areaCode),
                description: draft.description
            });
            await onChanged(updated.id);
            onSaved();
            onMessage("Spot を更新しました。");
        } catch (error) {
            onMessage(error.message);
        } finally {
            setIsSaving(false);
        }
    }

    async function remove() {
        if (!confirm("この Spot を削除します。関連データが残っている場合は削除できません。よろしいですか？")) {
            return;
        }

        setIsSaving(true);
        onMessage("");

        try {
            await deleteSpot({ id: spot.id });
            await onDeleted();
            onMessage("Spot を削除しました。");
        } catch (error) {
            onMessage(error.message);
        } finally {
            setIsSaving(false);
        }
    }

    return React.createElement("div", { className: "admin-card" },
        React.createElement("h4", null, "Spot"),
        React.createElement(SpotForm, {
            draft,
            areas,
            isSaving,
            onChange: setDraft,
            onSubmit: submit,
            onCancel: () => setDraft(createSpotDraft(spot)),
            submitLabel: "Spot を更新"
        }),
        canDelete ? React.createElement("button", { type: "button", className: "danger", onClick: remove, disabled: isSaving }, "Spot を削除") : null
    );
}

function AdminWorldSection({ items, canDelete, onChanged, onSaved, onMessage }) {
    return React.createElement(AdminEditableSection, {
        title: "VRChat Worlds",
        items,
        getLabel: (world) => world.name,
        createDraft: createWorldDraft,
        renderForm: (draft, setDraft) => React.createElement(WorldFields, { value: draft, onChange: setDraft }),
        onUpdate: (world, draft) => updateVRChatWorld({
            id: world.id,
            vrChatWorldId: normalizeWorldId(draft.vrChatWorldId),
            name: draft.name,
            recommendedCapacity: Number(draft.recommendedCapacity),
            capacity: Number(draft.capacity),
            description: draft.description,
            pc: draft.pc,
            android: draft.android,
            ios: draft.ios,
            isPrivate: draft.isPrivate
        }),
        onDelete: (world) => deleteVRChatWorld({ id: world.id }),
        canDelete,
        onChanged,
        onSaved,
        onMessage
    });
}

function AdminPlaceInfoSection({ items, canDelete, onChanged, onSaved, onMessage }) {
    return React.createElement(AdminEditableSection, {
        title: "Place Infos",
        items,
        getLabel: (placeInfo) => placeInfo.name,
        createDraft: createPlaceInfoDraft,
        renderForm: (draft, setDraft) => React.createElement(PlaceInfoFields, { value: draft, onChange: setDraft }),
        onUpdate: (placeInfo, draft) => updatePlaceInfo({
            id: placeInfo.id,
            name: draft.name,
            address: draft.address,
            businessInformation: draft.businessInformation
        }),
        onDelete: (placeInfo) => deletePlaceInfo({ id: placeInfo.id }),
        canDelete,
        onChanged,
        onSaved,
        onMessage
    });
}

function AdminWebLinkSection({ items, canDelete, onChanged, onSaved, onMessage }) {
    return React.createElement(AdminEditableSection, {
        title: "Web Links",
        items,
        getLabel: (webLink) => webLink.siteName,
        createDraft: createWebLinkDraft,
        renderForm: (draft, setDraft) => React.createElement(WebLinkFields, { value: draft, onChange: setDraft }),
        onUpdate: (webLink, draft) => updateWebLink({
            id: webLink.id,
            siteName: draft.siteName,
            url: draft.url
        }),
        onDelete: (webLink) => deleteWebLink({ id: webLink.id }),
        canDelete,
        onChanged,
        onSaved,
        onMessage
    });
}

function AdminCommentSection({ items, canDelete, onChanged, onSaved, onMessage }) {
    return React.createElement(AdminEditableSection, {
        title: "Comments",
        items,
        getLabel: (comment) => comment.comments.slice(0, 40) || comment.id,
        createDraft: (comment) => ({ comments: comment.comments }),
        renderForm: (draft, setDraft) => React.createElement(CommentFields, {
            value: draft.comments,
            onChange: (comments) => setDraft({ comments })
        }),
        onUpdate: (comment, draft) => updateComment({
            id: comment.id,
            comments: draft.comments
        }),
        onDelete: (comment) => deleteComment({ id: comment.id }),
        canDelete,
        onChanged,
        onSaved,
        onMessage
    });
}

function AdminEditableSection({ title, items, getLabel, createDraft, renderForm, onUpdate, onDelete, canDelete, onChanged, onSaved, onMessage }) {
    const [editingId, setEditingId] = useState(null);
    const [draft, setDraft] = useState(null);
    const [isSaving, setIsSaving] = useState(false);

    function beginEdit(item) {
        setEditingId(item.id);
        setDraft(createDraft(item));
    }

    async function submit(event, item) {
        event.preventDefault();
        setIsSaving(true);
        onMessage("");

        try {
            await onUpdate(item, draft);
            setEditingId(null);
            setDraft(null);
            await onChanged();
            onSaved();
            onMessage(`${title} を更新しました。`);
        } catch (error) {
            onMessage(error.message);
        } finally {
            setIsSaving(false);
        }
    }

    async function remove(item) {
        if (!confirm(`${getLabel(item)} を削除します。よろしいですか？`)) {
            return;
        }

        setIsSaving(true);
        onMessage("");

        try {
            await onDelete(item);
            await onChanged();
            onMessage(`${title} を削除しました。`);
        } catch (error) {
            onMessage(error.message);
        } finally {
            setIsSaving(false);
        }
    }

    return React.createElement("div", { className: "admin-card" },
        React.createElement("h4", null, title),
        items.length === 0
            ? React.createElement("p", { className: "meta" }, "編集可能な対象データはありません。")
            : items.map((item) => React.createElement("div", { key: item.id, className: "admin-row" },
                editingId === item.id
                    ? React.createElement("form", { className: "content-form", onSubmit: (event) => submit(event, item) } as React.FormHTMLAttributes<HTMLFormElement>,
                        renderForm(draft, setDraft),
                        React.createElement("div", { className: "actions" },
                            React.createElement("button", { type: "submit", disabled: isSaving }, isSaving ? "保存中..." : "更新"),
                            React.createElement("button", { type: "button", className: "secondary", onClick: () => setEditingId(null), disabled: isSaving }, "キャンセル")
                        )
                    )
                    : React.createElement(React.Fragment, null,
                        React.createElement("p", { className: "meta" }, getLabel(item)),
                        React.createElement("div", { className: "actions" },
                            React.createElement("button", { type: "button", className: "secondary", onClick: () => beginEdit(item), disabled: isSaving }, "編集"),
                            canDelete ? React.createElement("button", { type: "button", className: "danger", onClick: () => remove(item), disabled: isSaving }, "削除") : null
                        )
                    )
            ))
    );
}

function WorldFields({ value, onChange }) {
    const update = (key) => (event) => onChange({ ...value, [key]: event.target.type === "checkbox" ? event.target.checked : event.target.value });

    return React.createElement("div", { className: "form-grid" },
        React.createElement("label", null, "VRChat World ID または URL", React.createElement("input", { value: value.vrChatWorldId, onChange: update("vrChatWorldId"), required: true, placeholder: "wrld_... または https://vrchat.com/home/world/wrld_.../info" })),
        React.createElement("label", null, "ワールド名", React.createElement("input", { value: value.name, onChange: update("name"), required: true })),
        React.createElement("div", { className: "two-column" },
            React.createElement("label", null, "推奨人数", React.createElement("input", { type: "number", min: "0", value: value.recommendedCapacity, onChange: update("recommendedCapacity"), required: true })),
            React.createElement("label", null, "最大人数", React.createElement("input", { type: "number", min: "0", value: value.capacity, onChange: update("capacity"), required: true }))
        ),
        React.createElement("label", null, "説明", React.createElement("textarea", { value: value.description, onChange: update("description"), required: true, rows: 3 })),
        React.createElement("div", { className: "check-row" },
            React.createElement("label", null, React.createElement("input", { type: "checkbox", checked: value.pc, onChange: update("pc") }), "PC"),
            React.createElement("label", null, React.createElement("input", { type: "checkbox", checked: value.android, onChange: update("android") }), "Android"),
            React.createElement("label", null, React.createElement("input", { type: "checkbox", checked: value.ios, onChange: update("ios") }), "iOS"),
            React.createElement(
                "label",
                null,
                React.createElement("input", {
                    type: "checkbox",
                    checked: value.isPrivate,
                    onChange: update("isPrivate")
                }),
                "VRChat上で非公開（private release）"
            )
        )
    );
}

function PlaceInfoFields({ value, onChange }) {
    const update = (key) => (event) => onChange({ ...value, [key]: event.target.value });

    return React.createElement("div", { className: "form-grid" },
        React.createElement("label", null, "場所名", React.createElement("input", { value: value.name, onChange: update("name"), required: true })),
        React.createElement("label", null, "所在地", React.createElement("input", { value: value.address, onChange: update("address"), required: true })),
        React.createElement("label", null, "営業情報 Markdown", React.createElement("textarea", { value: value.businessInformation, onChange: update("businessInformation"), required: true, rows: 4, placeholder: "- 昼: 11:00-14:00\n- 夜: 17:00-22:00\n- 定休日: 火曜" }))
    );
}

function WebLinkFields({ value, onChange }) {
    const update = (key) => (event) => onChange({ ...value, [key]: event.target.value });

    return React.createElement("div", { className: "form-grid" },
        React.createElement("label", null, "サイト名", React.createElement("input", { value: value.siteName, onChange: update("siteName"), required: true, placeholder: "公式サイト / 食べログ / X など" })),
        React.createElement("label", null, "URL", React.createElement("input", { type: "url", value: value.url, onChange: update("url"), required: true }))
    );
}

function CommentFields({ value, onChange }) {
    return React.createElement("label", null,
        "コメント Markdown",
        React.createElement("textarea", { value, onChange: (event) => onChange(event.target.value), required: true, rows: 4 } as React.TextareaHTMLAttributes<HTMLTextAreaElement>)
    );
}

function SearchPanel({ query, resultCount, onChange, onSubmit, onClear, onFind, canRegister, finding, candidateCount, hasFilter, compact = false }) {
    return React.createElement("form", { className: compact ? "top-search-form" : "card search-card", onSubmit },
        React.createElement("label", { className: compact ? "top-search-label" : undefined },
            "Spot 検索",
            React.createElement("input", {
                type: "search",
                value: query,
                onChange: (event) => onChange(event.target.value),
                placeholder: "スポット名・説明、または登録したい地名"
            })
        ),
        compact
            ? React.createElement("span", { className: "top-search-count", "aria-live": "polite" }, candidateCount ? `候補 ${candidateCount} 件` : `${resultCount} spots`)
            : React.createElement("p", { className: "meta" },
                query.trim()
                    ? `検索結果: ${resultCount} 件`
                    : `表示中: ${resultCount} 件`
            ),
        React.createElement("div", { className: compact ? "top-search-actions" : "actions" },
            React.createElement("button", { type: "submit" }, "既存検索"),
            React.createElement("button", {
                type: "button", onClick: onFind, disabled: !canRegister || finding || !query.trim() || query.trim().length > 200,
                title: "ログイン・VRChat表示名登録後に地名を検索できます"
            }, finding ? "検索中…" : "新規登録"),
            React.createElement("button", { type: "button", className: "secondary", onClick: onClear, disabled: !query.trim() && !candidateCount && !finding && !hasFilter }, "クリア")
        ),
        React.createElement("small", { className: "search-credit" },
            "新規登録時のみ検索語を Nominatim に送信します。個人情報は入力しないでください。 ",
            React.createElement("a", { href: "https://www.openstreetmap.org/copyright", target: "_blank", rel: "noopener noreferrer" },
                "© OpenStreetMap contributors")
        )
    );
}

function EmptyState({ onReload, currentUser, onOpenProfile }) {
    return React.createElement("section", { className: "card" },
        React.createElement("h3", null, "Spot を選択してください"),
        React.createElement("p", { className: "meta" }, "地図上の marker をクリックすると詳細が表示されます。新しい Spot は地図を右クリックして登録します。"),
        currentUser && !currentUser.hasVRChatDisplayName
            ? React.createElement("button", { type: "button", onClick: onOpenProfile }, "VRChat表示名を登録")
            : null,
        React.createElement("button", { type: "button", className: "secondary", onClick: onReload }, "Spot を再読み込み")
    );
}

function SpotList({ spots, areas, selectedSpotId, resetKey, onSelect }) {
    const groups = useMemo(
        () => groupSpotsByArea(spots, areas),
        [spots, areas]);
    const [openCategories, setOpenCategories] = useState(() => new Set<string>());

    useEffect(() => {
        setOpenCategories(new Set());
    }, [resetKey]);

    useEffect(() => {
        if (!selectedSpotId) {
            return;
        }

        const selectedSpot = spots.find((spot) => spot.id === selectedSpotId);
        if (!selectedSpot) {
            return;
        }

        const selectedKey = getSpotCategoryKey(selectedSpot, areas);
        const availableKeys = new Set(groups.map((group) => group.key));
        setOpenCategories((current) => {
            const next = new Set(
                [...current].filter((key) => availableKeys.has(key)));
            next.add(selectedKey);

            return next.size === current.size &&
                [...next].every((key) => current.has(key))
                ? current
                : next;
        });
    }, [areas, groups, selectedSpotId, spots]);

    function toggleCategory(key: string) {
        setOpenCategories((current) => {
            const next = new Set(current);
            if (next.has(key)) {
                next.delete(key);
            } else {
                next.add(key);
            }

            return next;
        });
    }

    return React.createElement("section", { className: "card" },
        React.createElement("h3", null, "Spot 一覧"),
        spots.length === 0
            ? React.createElement("p", { className: "meta" }, "登録済み Spot はありません。")
            : React.createElement("div", { className: "spot-region-list" }, groups.map((group) => {
                const isOpen = openCategories.has(group.key);
                const panelId = `spot-region-${group.key}`;

                return React.createElement("section", { key: group.key, className: "spot-region-group" },
                    React.createElement("button", {
                        type: "button",
                        className: "spot-region-heading",
                        "aria-expanded": isOpen,
                        "aria-controls": panelId,
                        onClick: () => toggleCategory(group.key)
                    },
                        React.createElement("span", { className: "spot-region-chevron", "aria-hidden": "true" }, isOpen ? "⌄" : "›"),
                        React.createElement("span", { className: "spot-region-name" }, group.name),
                        React.createElement("span", { className: "spot-region-count" }, group.spots.length)
                    ),
                    React.createElement("div", {
                        id: panelId,
                        className: "spot-region-panel",
                        hidden: !isOpen
                    }, group.spots.map((spot) =>
                        React.createElement("button", {
                            key: spot.id,
                            type: "button",
                            className: spot.id === selectedSpotId ? "" : "secondary",
                            onClick: () => onSelect(spot)
                        }, spot.name)
                    ))
                );
            })
            )
    );
}

function renderWorld(world) {
    const url = getWorldPageUrl(world);

    return React.createElement(React.Fragment, null,
        React.createElement(OgpPreviewCard, {
            url,
            fallbackTitle: world.name,
            fallbackDescription: world.description
        }),
        React.createElement("p", { className: "meta" }, `追加ユーザー: ${world.registeredByDisplayName}`),
        React.createElement("p", { className: "meta" }, `人数: ${world.recommendedCapacity} 推奨 / ${world.capacity} 最大`),
        React.createElement("p", { className: "meta" }, `Platform: ${platformLabel(world)}`)
    );
}

function renderPlaceInfo(placeInfo) {
    return React.createElement(React.Fragment, null,
        React.createElement("strong", null, placeInfo.name),
        React.createElement("p", { className: "meta" }, `追加ユーザー: ${placeInfo.registeredByDisplayName}`),
        React.createElement("p", { className: "meta" }, placeInfo.address),
        renderMarkdown(placeInfo.businessInformation)
    );
}

function renderWebLink(webLink) {
    return React.createElement(React.Fragment, null,
        React.createElement(OgpPreviewCard, {
            url: webLink.url,
            fallbackTitle: webLink.siteName
        }),
        React.createElement("p", { className: "meta" }, `追加ユーザー: ${webLink.registeredByDisplayName}`)
    );
}

function OgpPreviewCard({ url, fallbackTitle, fallbackDescription = "" }) {
    const [preview, setPreview] = useState(null);

    useEffect(() => {
        let cancelled = false;
        getWebLinkPreview(url)
            .then((loaded) => {
                if (!cancelled) {
                    setPreview(loaded);
                }
            })
            .catch(() => {
                if (!cancelled) {
                    setPreview(null);
                }
            });

        return () => {
            cancelled = true;
        };
    }, [url]);

    const title = preview?.title ?? fallbackTitle;
    const description = preview?.description ?? fallbackDescription;
    const siteName = preview?.siteName;
    const imageUrl = preview?.imageUrl;

    return React.createElement("div", { className: "ogp-card" },
        imageUrl ? React.createElement("img", { src: imageUrl, alt: "", loading: "lazy" }) : null,
        React.createElement("div", null,
            siteName ? React.createElement("p", { className: "eyebrow" }, siteName) : null,
            React.createElement("strong", null, title),
            description ? React.createElement("p", { className: "meta" }, description) : null,
            React.createElement("a", { href: url, target: "_blank", rel: "noopener noreferrer" }, url)
        )
    );
}

function renderComment(comment) {
    return React.createElement(React.Fragment, null,
        renderMarkdown(comment.comments),
        React.createElement("p", { className: "meta" }, `追加ユーザー: ${comment.registeredByDisplayName}`)
    );
}

export async function loadCurrentUser() {
    const response = await fetch("/auth/me");
    if (!response.ok) {
        return null;
    }

    return response.json();
}

async function loadDevelopmentUsers() {
    const response = await fetch("/auth/dev/users");
    if (!response.ok) {
        return [];
    }

    return response.json();
}

async function loadDevelopmentApp() {
    const response = await fetch("/auth/dev/app");
    if (!response.ok) {
        return null;
    }

    return response.json();
}

export async function loadAreas() {
    const body = await postJson("/areas/list", {});
    return unwrap(body).areas ?? [];
}

export async function loadSpots(query = "") {
    const body = await postJson("/spots/list", { query });
    return unwrap(body).spots ?? [];
}

export async function getSpot(id) {
    const body = await postJson("/spots/get", { id });
    return unwrap(body);
}

async function createSpot(payload) {
    const body = await postJson("/spots/create", payload);
    return unwrap(body).spot;
}

async function previewKmlImport(payload) {
    const body = await postJson("/spots/import/kml/preview", payload);
    return unwrap(body);
}

async function importKmlSpots(payload) {
    const body = await postJson("/spots/import/kml", payload);
    return unwrap(body);
}

async function exportKmlSpots(payload) {
    const body = await postJson("/spots/export/kml", payload);
    return unwrap(body);
}

async function updateSpot(payload) {
    const body = await postJson("/spots/update", payload);
    return unwrap(body).spot;
}

async function deleteSpot(payload) {
    const body = await postJson("/spots/delete", payload);
    return unwrap(body);
}

async function createVRChatWorld(payload) {
    const body = await postJson("/vrchat-worlds/create", payload);
    return unwrap(body).world;
}

async function updateVRChatWorld(payload) {
    const body = await postJson("/vrchat-worlds/update", payload);
    return unwrap(body).world;
}

async function deleteVRChatWorld(payload) {
    const body = await postJson("/vrchat-worlds/delete", payload);
    return unwrap(body);
}

async function createPlaceInfo(payload) {
    const body = await postJson("/place-infos/create", payload);
    return unwrap(body).placeInfo;
}

async function updatePlaceInfo(payload) {
    const body = await postJson("/place-infos/update", payload);
    return unwrap(body).placeInfo;
}

async function deletePlaceInfo(payload) {
    const body = await postJson("/place-infos/delete", payload);
    return unwrap(body);
}

async function createWebLink(payload) {
    const body = await postJson("/web-links/create", payload);
    return unwrap(body).webLink;
}

async function getWebLinkPreview(url) {
    const body = await postJson("/web-links/preview", { url });
    return unwrap(body).preview;
}

async function updateWebLink(payload) {
    const body = await postJson("/web-links/update", payload);
    return unwrap(body).webLink;
}

async function deleteWebLink(payload) {
    const body = await postJson("/web-links/delete", payload);
    return unwrap(body);
}

async function createComment(payload) {
    const body = await postJson("/comments/create", payload);
    return unwrap(body).comment;
}

async function updateComment(payload) {
    const body = await postJson("/comments/update", payload);
    return unwrap(body).comment;
}

async function deleteComment(payload) {
    const body = await postJson("/comments/delete", payload);
    return unwrap(body);
}

export async function postJson(url, payload) {
    const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
    });

    if (!response.ok) {
        if (url === "/locations/search") {
            if (response.status === 429) throw new Error("検索が集中しています。少し待ってから再検索してください。");
            if (response.status >= 500) throw new Error("現在、候補地を検索できません。地図の右クリックでも登録できます。");
        }
        const problem = await response.json().catch(() => null);
        throw new Error(problem?.title ?? problem?.detail ?? `${url} failed with ${response.status}`);
    }

    return response.json();
}

export function unwrap(body) {
    return body?.value ?? body;
}

function readFileAsBase64(file) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.addEventListener("load", () => {
            const result = String(reader.result ?? "");
            resolve(result.includes(",") ? result.split(",", 2)[1] : result);
        });
        reader.addEventListener("error", () => reject(new Error("ファイルを読み込めませんでした。")));
        reader.readAsDataURL(file);
    });
}

function downloadText(content, fileName, contentType) {
    const blob = new Blob([content], { type: contentType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = fileName;
    anchor.click();
    URL.revokeObjectURL(url);
}

function formatCoordinate(value) {
    return roundCoordinate(Number(value)).toFixed(6);
}

export function formatAreaName(areaCode, areas) {
    const numericAreaCode = Number(areaCode);
    const area = areas.find((item) => item.areaCode === numericAreaCode);
    return area ? area.areaName : `未定義エリア (${numericAreaCode})`;
}

function getLinkedSpotId() {
    const params = new URLSearchParams(window.location.search);
    const queryValue = params.get("spotId") ?? params.get("spot");
    if (queryValue) {
        return queryValue;
    }

    const hashValue = window.location.hash.match(/spot=([^&]+)/)?.[1];
    return hashValue ? decodeURIComponent(hashValue) : null;
}

function setLinkedSpotId(spotId) {
    const url = new URL(window.location.href);
    url.searchParams.set("spotId", spotId);
    url.searchParams.delete("spot");
    url.hash = "";
    window.history.replaceState(null, "", url);
}

function clearLinkedSpotId() {
    const url = new URL(window.location.href);
    url.searchParams.delete("spotId");
    url.searchParams.delete("spot");
    url.hash = "";
    window.history.replaceState(null, "", url);
}

function createEmptyWorld() {
    return {
        vrChatWorldId: "",
        name: "",
        recommendedCapacity: 16,
        capacity: 32,
        description: "",
        pc: true,
        android: false,
        ios: false,
        isPrivate: false
    };
}

function createSpotDraft(spot) {
    return {
        name: spot.name,
        description: spot.description,
        latitude: spot.latitude,
        longitude: spot.longitude,
        areaCode: spot.areaCode
    };
}

function createWorldDraft(world) {
    return {
        vrChatWorldId: world.vrChatWorldId,
        name: world.name,
        recommendedCapacity: world.recommendedCapacity,
        capacity: world.capacity,
        description: world.description,
        pc: world.pc,
        android: world.android,
        ios: world.ios,
        isPrivate: world.isPrivate
    };
}

function createEmptyPlaceInfo() {
    return {
        name: "",
        address: "",
        businessInformation: "- 昼: 11:00-14:00\n- 夜: 17:00-22:00\n- 定休日: 不定休"
    };
}

function createPlaceInfoDraft(placeInfo) {
    return {
        name: placeInfo.name,
        address: placeInfo.address,
        businessInformation: placeInfo.businessInformation
    };
}

function createEmptyWebLink() {
    return {
        siteName: "",
        url: ""
    };
}

function createWebLinkDraft(webLink) {
    return {
        siteName: webLink.siteName,
        url: webLink.url
    };
}

function normalizeWorldId(value) {
    const trimmed = value.trim();
    const match = trimmed.match(/wrld_[0-9a-fA-F-]+/);
    return match?.[0] ?? trimmed;
}

function getWorldPageUrl(world) {
    if (world.worldPageUrl) {
        return world.worldPageUrl;
    }

    return `https://vrchat.com/home/world/${normalizeWorldId(world.vrChatWorldId)}/info`;
}

function platformLabel(world) {
    return [
        world.pc ? "PC" : null,
        world.android ? "Android" : null,
        world.ios ? "iOS" : null
    ].filter(Boolean).join(" / ") || "未設定";
}

function emptyToNull(value) {
    const trimmed = value.trim();
    if (trimmed === "") {
        return null;
    }

    return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function renderMarkdown(value) {
    const lines = String(value ?? "").split(/\r?\n/);
    const elements = [];
    let index = 0;

    while (index < lines.length) {
        const line = lines[index];

        if (line.trim() === "") {
            index += 1;
            continue;
        }

        const heading = line.match(/^(#{1,3})\s+(.+)$/);
        if (heading) {
            const tag = `h${Math.min(heading[1].length + 2, 5)}`;
            elements.push(React.createElement(tag, { key: `h-${index}` }, renderMarkdownInline(heading[2])));
            index += 1;
            continue;
        }

        if (/^-\s+/.test(line)) {
            const items = [];
            while (index < lines.length && /^-\s+/.test(lines[index])) {
                items.push(React.createElement("li", { key: `li-${index}` }, renderMarkdownInline(lines[index].replace(/^-\s+/, ""))));
                index += 1;
            }
            elements.push(React.createElement("ul", { key: `ul-${index}` }, items));
            continue;
        }

        const paragraphLines = [];
        while (
            index < lines.length &&
            lines[index].trim() !== "" &&
            !/^(#{1,3})\s+/.test(lines[index]) &&
            !/^-\s+/.test(lines[index])
        ) {
            paragraphLines.push(lines[index]);
            index += 1;
        }

        elements.push(React.createElement("p", { key: `p-${index}` }, joinMarkdownLines(paragraphLines)));
    }

    return React.createElement("div", { className: "markdown-body" }, elements);
}

function joinMarkdownLines(lines) {
    return lines.flatMap((line, index) => {
        const nodes = renderMarkdownInline(line);
        return index === 0 ? nodes : [React.createElement("br", { key: `br-${index}` }), ...nodes];
    });
}

function renderMarkdownInline(text) {
    const nodes = [];
    const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
    let cursor = 0;
    let match;

    while ((match = pattern.exec(text)) !== null) {
        if (match.index > cursor) {
            nodes.push(text.slice(cursor, match.index));
        }

        const token = match[0];
        const key = `${match.index}-${token}`;
        if (token.startsWith("`")) {
            nodes.push(React.createElement("code", { key }, token.slice(1, -1)));
        } else if (token.startsWith("**")) {
            nodes.push(React.createElement("strong", { key }, token.slice(2, -2)));
        } else if (token.startsWith("*")) {
            nodes.push(React.createElement("em", { key }, token.slice(1, -1)));
        } else {
            const link = token.match(/^\[([^\]]+)\]\(([^)]+)\)$/);
            const href = safeMarkdownUrl(link?.[2] ?? "");
            nodes.push(href
                ? React.createElement("a", { key, href, target: "_blank", rel: "noopener noreferrer" }, link?.[1] ?? href)
                : link?.[1] ?? token);
        }

        cursor = match.index + token.length;
    }

    if (cursor < text.length) {
        nodes.push(text.slice(cursor));
    }

    return nodes;
}

function safeMarkdownUrl(value) {
    const trimmed = value.trim();
    return /^https?:\/\//i.test(trimmed) ? trimmed : null;
}

function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, (character) => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        "\"": "&quot;",
        "'": "&#039;"
    }[character]));
}

const rootElement = document.querySelector("#root");
if (rootElement && document.body.dataset.app === "map") {
    createRoot(rootElement).render(React.createElement(App));
}
