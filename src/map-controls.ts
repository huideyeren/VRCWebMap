export const MapZoomOptions = {
    minZoom: 5,
    maxZoom: 19,
    zoomSnap: 0.25,
    zoomDelta: 0.25
};

export const GsiSeamlessPhotoUrl = "https://cyberjapandata.gsi.go.jp/xyz/seamlessphoto/{z}/{x}/{y}.jpg";

const coordinateFormatter = new Intl.NumberFormat("en-US", {
    useGrouping: false,
    maximumFractionDigits: 6
});

export function roundCoordinate(value: number): number {
    const rounded = Number(coordinateFormatter.format(value));
    return rounded === 0 ? 0 : rounded;
}
