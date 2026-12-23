using Kawa.Abstractions;
using VrcWebMap.Backend.Contracts.Spots;
using VrcWebMap.Backend.UseCases.Users;
using static VrcWebMap.Backend.Contracts.Spots.ReassignSpotAreas;

namespace VrcWebMap.Backend.UseCases.Spots;

[KawaUseCase("spots.reassignAreas", Summary = "Reassign spot areas", Description = "座標からエリアの変更候補を確認し、選択分を更新します。",
    Version = "v1", Tags = new[] { "Spot Management" })]
public sealed class ReassignSpotAreasUseCase(ISpotRepository spots, ICurrentActorAccessor currentActor,
    AreaBoundaries boundaries) : IUseCase<Request, Response>
{
    public Task<KawaResult<Response>> ExecuteAsync(Request request, CancellationToken cancellationToken = default)
    {
        var error = CurrentActorPolicy.RequireWriter(currentActor, out var actor);
        if (error is not null || !actor!.IsAdmin)
            return Task.FromResult(KawaResult<Response>.Failure(error ??
                new KawaError(KawaErrorKind.Forbidden, "エリア再設定は管理者専用です。")));
        if (!boundaries.Available)
            return Task.FromResult(KawaResult<Response>.Failure(
                new KawaError(KawaErrorKind.Validation, "境界データがありません。area-boundaries.json を配置してください。")));

        var selected = (request.Selected ?? []).ToHashSet();
        var candidates = new List<Change>();
        int unresolved = 0, updated = 0;
        foreach (var spot in spots.List())
        {
            cancellationToken.ThrowIfCancellationRequested();
            var code = boundaries.Resolve(spot.Latitude, spot.Longitude);
            if (code is null)
            {
                unresolved++;
                continue;
            }
            if (code == spot.AreaCode) continue;
            var change = new Change(spot.Id, spot.Name, spot.Latitude, spot.Longitude, spot.AreaCode,
                code.Value, spot.Description.Contains("出典KML:", StringComparison.Ordinal));
            if (selected.Contains(change) && spots.TryUpdateArea(spot, code.Value))
                updated++;
            else
                candidates.Add(change);
        }
        return Task.FromResult(KawaResult<Response>.Success(
            new(candidates.ToArray(), unresolved, updated, selected.Count - updated)));
    }
}
