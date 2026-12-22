namespace VrcWebMap.Backend.Contracts.Spots;

/// <summary>新規 Spot の登録位置を選ぶための一時的な候補です。</summary>
public static class SearchLocationCandidates
{
    public sealed record Request(string Query);
    public sealed record Response(Candidate[] Candidates);
    public sealed record Candidate(string Name, string DisplayName, double Latitude, double Longitude);
}
