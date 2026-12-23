using Kawa.Abstractions;
using VrcWebMap.Backend.Contracts.Spots;
using VrcWebMap.Backend.Models;
using VrcWebMap.Backend.UseCases.Resources;
using VrcWebMap.Backend.UseCases.Users;

namespace VrcWebMap.Backend.UseCases.Spots;

[KawaUseCase(
    "spots.update",
    Summary = "Update spot",
    Description = "既存のスポット管理レコードを更新します。",
    Version = "v1",
    Tags = new[] { "Spot Management" })]
[KawaErrorResponse(KawaErrorKind.Validation, Description = "スポットの入力値が不正です。")]
[KawaErrorResponse(KawaErrorKind.NotFound, Description = "スポットが見つかりません。")]
/// <summary>
/// 既存スポットを更新するユースケースです。
/// </summary>
public sealed class UpdateSpotUseCase(
    ISpotRepository spots,
    IDiscordUserRepository users,
    ICurrentActorAccessor currentActor)
    : IUseCase<UpdateSpot.Request, UpdateSpot.Response>
{
    /// <summary>
    /// 指定された ID のスポットを更新します。
    /// </summary>
    /// <param name="request">更新対象 ID と更新後の値を含むリクエストです。</param>
    /// <param name="cancellationToken">キャンセル通知です。</param>
    /// <returns>更新されたスポット、検証エラー、または未検出エラーを返します。</returns>
    public Task<KawaResult<UpdateSpot.Response>> ExecuteAsync(
        UpdateSpot.Request request,
        CancellationToken cancellationToken = default)
    {
        var actorError = CurrentActorPolicy.RequireWriter(currentActor, out var actor);
        if (actorError is not null)
        {
            return Task.FromResult(KawaResult<UpdateSpot.Response>.Failure(actorError));
        }

        if (!spots.TryGet(request.Id, out var existing))
        {
            var error = new KawaError(KawaErrorKind.NotFound, "スポットが見つかりません。");
            return Task.FromResult(KawaResult<UpdateSpot.Response>.Failure(error));
        }

        if (!SpotAuthorization.CanMutate(existing.RegisteredByUserId, actor!.DiscordUserId, actor.IsAdmin))
        {
            var error = new KawaError(KawaErrorKind.Forbidden, "スポットを変更する権限がありません。");
            return Task.FromResult(KawaResult<UpdateSpot.Response>.Failure(error));
        }

        var validationError = SpotValidation.Validate(
            existing.RegisteredByUserId,
            request.Name,
            request.Latitude,
            request.Longitude,
            request.AreaCode,
            request.Description);

        if (validationError is not null)
        {
            return Task.FromResult(KawaResult<UpdateSpot.Response>.Failure(validationError));
        }

        var spot = new Spot(
            request.Id,
            existing.RegisteredByUserId,
            request.Name.Trim(),
            SpotCoordinate.Round(request.Latitude),
            SpotCoordinate.Round(request.Longitude),
            request.AreaCode,
            request.Description.Trim(),
            existing.RegisteredAt);

        spots.Upsert(spot);

        var mapper = new PublicResourceMapper(users.List(), actor);
        var response = new UpdateSpot.Response(
            mapper.ToSpot(
                spot,
                spots.ListWorlds().Any(world => world.SpotId == spot.Id),
                spots.ListPlaceInfos().Any(placeInfo => placeInfo.SpotId == spot.Id)));
        return Task.FromResult(KawaResult<UpdateSpot.Response>.Success(response));
    }
}
