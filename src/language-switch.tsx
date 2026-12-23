import React, { useSyncExternalStore } from "react";
import { changeLocale, languages, locale, t, type Locale } from "./i18n";

document.documentElement.lang = locale;

function subscribe(update: () => void) {
    window.addEventListener("vrc-language", update);
    return () => window.removeEventListener("vrc-language", update);
}

export function useLocale() {
    return useSyncExternalStore(subscribe, () => locale, () => locale);
}

export function LanguageSwitch() {
    const selected = useLocale();
    return <label className="language-switch">
        <span><span aria-hidden="true">🌐</span> {t("言語")}</span>
        <select value={selected} onChange={event => changeLocale(event.target.value as Locale)}>
            {Object.entries(languages).map(([code, name]) =>
                <option key={code} lang={code} value={code}>{name}</option>)}
        </select>
    </label>;
}
