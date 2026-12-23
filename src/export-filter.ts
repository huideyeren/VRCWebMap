export type ExportSpot = {
    id: string;
    name: string;
    description: string;
    areaCode: number;
    registeredByDisplayName: string;
    registeredAt?: string | null;
};

export type ExportArea = {
    areaCode: number;
    areaName: string;
    categoryName: string;
    categoryOrder: number;
};

const normalize = (text: string) => text.normalize("NFKC").toLowerCase();

export function filterSpots(spots: ExportSpot[], areas: ExportArea[], query: string,
    region: string, selectedOnly: boolean, selected: Set<string>) {
    const terms = normalize(query).trim().split(/\s+/).filter(Boolean);
    const codes = new Set(areas.filter(a =>
        region === "area-" + a.areaCode || region === "group-" + a.categoryOrder
    ).map(a => a.areaCode));
    return spots.filter(spot => {
        if (region && !codes.has(spot.areaCode)) return false;
        if (selectedOnly && !selected.has(spot.id)) return false;
        if (!terms.length) return true;
        const text = normalize(spot.name + " " + spot.description);
        return terms.every(term => text.includes(term));
    });
}

export function setSelection(current: Set<string>, rows: Pick<ExportSpot, "id">[], checked: boolean) {
    const next = new Set(current);
    for (const { id } of rows) {
        if (checked) next.add(id);
        else next.delete(id);
    }
    return next;
}
