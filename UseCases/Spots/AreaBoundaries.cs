using System.Text.Json;

namespace VrcWebMap.Backend.UseCases.Spots;

public sealed class AreaBoundaries
{
    private readonly List<Polygon> polygons = [];
    public bool Available => polygons.Count > 0;

    // Each row contains the area code followed by a GeoJSON Polygon's rings.
    public AreaBoundaries(Stream data)
    {
        using var document = JsonDocument.Parse(data);
        foreach (var row in document.RootElement.EnumerateArray())
        {
            var rings = row[1].EnumerateArray().Select(ring => ring.EnumerateArray()
                .Select(p => (X: p[0].GetDouble(), Y: p[1].GetDouble())).ToArray()).ToArray();
            polygons.Add(new Polygon(row[0].GetInt32(), rings));
        }
    }

    public static AreaBoundaries Load(string path)
    {
        using Stream data = File.Exists(path) ? File.OpenRead(path) : new MemoryStream("[]"u8.ToArray());
        return new(data);
    }

    public int? Resolve(double latitude, double longitude)
    {
        int? result = null;
        foreach (var polygon in polygons)
        {
            if (!polygon.InBounds(longitude, latitude)) continue;
            var inside = false;
            foreach (var ring in polygon.Rings)
            {
                var a = ring[^1];
                foreach (var b in ring)
                {
                    var cross = (b.X - a.X) * (latitude - a.Y) - (b.Y - a.Y) * (longitude - a.X);
                    if (Math.Abs(cross) < 1e-12 &&
                        longitude >= Math.Min(a.X, b.X) && longitude <= Math.Max(a.X, b.X) &&
                        latitude >= Math.Min(a.Y, b.Y) && latitude <= Math.Max(a.Y, b.Y))
                        return null;
                    if ((a.Y > latitude) != (b.Y > latitude) && (cross > 0) == (b.Y > a.Y))
                        inside = !inside;
                    a = b;
                }
            }
            if (!inside) continue;
            if (result.HasValue && result != polygon.Code) return null;
            result = polygon.Code;
        }
        return result;
    }

    private sealed record Polygon(int Code, (double X, double Y)[][] Rings)
    {
        private readonly double west = Rings[0].Min(p => p.X);
        private readonly double east = Rings[0].Max(p => p.X);
        private readonly double south = Rings[0].Min(p => p.Y);
        private readonly double north = Rings[0].Max(p => p.Y);
        public bool InBounds(double x, double y) => x >= west && x <= east && y >= south && y <= north;
    }
}
