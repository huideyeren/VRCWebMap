using System.Globalization;
using System.Text.Json;
using Kawa.Abstractions;
using Microsoft.Extensions.Caching.Memory;
using VrcWebMap.Backend.UseCases.Spots;
using static VrcWebMap.Backend.Contracts.Spots.SearchLocationCandidates;

namespace VrcWebMap.Backend.Services;

// アプリ全体で1つだけ登録する。送信待ちの検索をキューに蓄積しない。
public sealed class NominatimLocationSearchService(IHttpClientFactory clients, TimeProvider clock)
    : ILocationSearchService, IDisposable
{
    private readonly MemoryCache cache = new(new MemoryCacheOptions { SizeLimit = 512 });
    private readonly SemaphoreSlim gate = new(1, 1);
    private long? lastCompletion;
    private TimeSpan cooldown = TimeSpan.FromSeconds(1);

    public async Task<KawaResult<Response>> SearchAsync(string query, CancellationToken cancellationToken)
    {
        if (cache.TryGetValue<Response>(query, out var hit) && hit != null)
            return KawaResult<Response>.Success(hit);
        if (!await gate.WaitAsync(0, cancellationToken))
            return Busy();

        try
        {
            if (lastCompletion is long last && clock.GetElapsedTime(last) < cooldown)
                return Busy();

            using var client = clients.CreateClient("Nominatim");
            if (client.BaseAddress is null)
                return Unavailable();
            var url = $"?format=jsonv2&limit=5&accept-language=ja&q={Uri.EscapeDataString(query)}";
            try
            {
                cooldown = TimeSpan.FromSeconds(1);
                using var response = await client.GetAsync(url, cancellationToken);
                if ((int)response.StatusCode is 429 or 503)
                {
                    var retry = response.Headers.RetryAfter;
                    var wait = retry?.Delta ?? (retry?.Date - clock.GetUtcNow());
                    cooldown = wait is { TotalSeconds: > 1 } ? wait.Value : TimeSpan.FromMinutes(1);
                    return Busy();
                }
                if (!response.IsSuccessStatusCode)
                    return Unavailable();

                using var json = JsonDocument.Parse(await response.Content.ReadAsByteArrayAsync(cancellationToken));
                if (json.RootElement.ValueKind != JsonValueKind.Array)
                    return Unavailable();

                var candidates = new List<Candidate>();
                foreach (var item in json.RootElement.EnumerateArray())
                {
                    if (item.ValueKind != JsonValueKind.Object ||
                        Text(item, "display_name") is not { } display ||
                        !Coordinate(item, "lat", 90, out var lat) ||
                        !Coordinate(item, "lon", 180, out var lon))
                        continue;

                    candidates.Add(new(Text(item, "name") ?? display.Split(',')[0], display, lat, lon));
                    if (candidates.Count == 5) break;
                }
                var result = new Response(candidates.ToArray());
                cache.Set(query, result, new MemoryCacheEntryOptions()
                    .SetSize(1).SetAbsoluteExpiration(TimeSpan.FromHours(24)));
                return KawaResult<Response>.Success(result);
            }
            finally
            {
                lastCompletion = clock.GetTimestamp();
            }
        }
        catch (OperationCanceledException) when (!cancellationToken.IsCancellationRequested)
        {
            return Unavailable();
        }
        catch (Exception ex) when (ex is HttpRequestException or JsonException or IOException)
        {
            return Unavailable();
        }
        finally
        {
            gate.Release();
        }
    }

    private static string? Text(JsonElement item, string key) =>
        item.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String &&
        value.GetString()?.Trim() is { Length: > 0 } text ? text : null;

    private static bool Coordinate(JsonElement item, string key, int limit, out double value) =>
        double.TryParse(Text(item, key), NumberStyles.Float, CultureInfo.InvariantCulture, out value)
        && Math.Abs(value) <= limit;

    private static KawaResult<Response> Busy() => KawaResult<Response>.Failure(
        new KawaError(KawaErrorKind.ResourceExhausted, "しばらく待ってから再検索してください。"));

    private static KawaResult<Response> Unavailable() => KawaResult<Response>.Failure(
        new KawaError(KawaErrorKind.Unavailable, "現在、候補地を検索できません。"));

    public void Dispose()
    {
        cache.Dispose();
        gate.Dispose();
    }
}
