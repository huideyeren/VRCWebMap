using System.Globalization;

namespace VrcWebMap.Backend.Models;

internal static class SpotCoordinate
{
    // 最短の往復可能な十進表記から丸め、double から decimal への変換で中間値がずれるのを防ぐ。
    public static double Round(double value)
    {
        var coordinate = decimal.Parse(value.ToString("R", CultureInfo.InvariantCulture),
            NumberStyles.Float, CultureInfo.InvariantCulture);
        return (double)Math.Round(coordinate, 6, MidpointRounding.AwayFromZero);
    }
}
