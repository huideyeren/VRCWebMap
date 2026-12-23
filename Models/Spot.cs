namespace VrcWebMap.Backend.Models;

/// <summary>
/// 地図上に表示・管理する基本地点です。
/// </summary>
/// <param name="Id">スポットの主キーです。</param>
/// <param name="RegisteredByUserId">このスポットを登録したユーザーの ID です。</param>
/// <param name="Name">スポット名です。</param>
/// <param name="Latitude">スポットの緯度です。</param>
/// <param name="Longitude">スポットの経度です。</param>
/// <param name="AreaCode">都道府県コードまたは地域コードです。</param>
/// <param name="Description">Markdown を想定したスポット説明です。</param>
/// <param name="RegisteredAt">サーバーでの登録日時（UTC）。記録のない既存地点は null。</param>
public sealed record Spot(
    Guid Id,
    string RegisteredByUserId,
    string Name,
    double Latitude,
    double Longitude,
    int AreaCode,
    string Description,
    DateTimeOffset? RegisteredAt = null);
