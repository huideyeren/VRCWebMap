namespace VrcWebMap.Backend.Contracts.Spots;

public static class ReassignSpotAreas
{
    // Empty selection previews only. Apply requires the exact reviewed values.
    public sealed record Request(Change[]? Selected = null);
    public sealed record Change(Guid Id, string Name, double Latitude, double Longitude,
        int AreaCode, int NewAreaCode, bool HasKmlSource);
    public sealed record Response(Change[] Candidates, int Unresolved, int Updated, int Skipped);
}
