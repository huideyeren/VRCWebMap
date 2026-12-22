using Kawa.Abstractions;
using VrcWebMap.Backend.Models;
using VrcWebMap.Backend.UseCases.Users;
using static VrcWebMap.Backend.Contracts.Spots.SearchLocationCandidates;

namespace VrcWebMap.Backend.UseCases.Spots;

public interface ILocationSearchService
{
    Task<KawaResult<Response>> SearchAsync(string query, CancellationToken cancellationToken);
}

[KawaUseCase("locations.search", Summary = "Search registration candidates",
    Description = "新規 Spot の登録候補を最大5件取得します。", Version = "v1", Tags = new[] { "Spot Management" })]
[KawaErrorResponse(KawaErrorKind.Validation, Description = "検索語が不正です。")]
[KawaErrorResponse(KawaErrorKind.Forbidden, Description = "Spot 登録権限が必要です。")]
[KawaErrorResponse(KawaErrorKind.ResourceExhausted, Description = "検索間隔が短すぎます。")]
[KawaErrorResponse(KawaErrorKind.Unavailable, Description = "検索サービスを利用できません。")]
public sealed class SearchLocationCandidatesUseCase(
    ICurrentActorAccessor actor, ILocationSearchService search) : IUseCase<Request, Response>
{
    public async Task<KawaResult<Response>> ExecuteAsync(Request request, CancellationToken cancellationToken = default)
    {
        var error = CurrentActorPolicy.RequireWriter(actor, out _);
        if (error is not null)
            return KawaResult<Response>.Failure(error);

        var query = request.Query?.Trim();
        if (string.IsNullOrEmpty(query) || query.Length > 200 || query.Any(char.IsControl))
            return KawaResult<Response>.Failure(new KawaError(KawaErrorKind.Validation, "検索語は1〜200文字で入力してください。"));

        var result = await search.SearchAsync(query, cancellationToken);
        if (result.IsFailure) return result;

        return KawaResult<Response>.Success(new Response(result.Value!.Candidates.Select(c => c with
        {
            Latitude = SpotCoordinate.Round(c.Latitude),
            Longitude = SpotCoordinate.Round(c.Longitude)
        }).ToArray()));
    }
}
