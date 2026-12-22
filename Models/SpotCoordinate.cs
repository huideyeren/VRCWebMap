namespace VrcWebMap.Backend.Models;

internal static class SpotCoordinate
{
    // 範囲検証後に丸める。南緯・西経の中間値も絶対値が大きい側へ寄せる。
    public static double Round(double value) =>
        (double)Math.Round((decimal)value, 6, MidpointRounding.AwayFromZero);
}
