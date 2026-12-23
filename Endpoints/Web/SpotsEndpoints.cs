using Kawa.Web;
using VrcWebMap.Backend.Contracts.Spots;
using VrcWebMap.Backend.UseCases.Spots;

namespace VrcWebMap.Backend.Endpoints.Web;

/// <summary>
/// スポット管理ユースケースを Web エンドポイントとして公開します。
/// </summary>
public static class SpotsEndpoints
{
    /// <summary>
    /// スポット管理用の Kawa エンドポイントを登録します。
    /// </summary>
    /// <param name="endpoints">エンドポイントルートビルダーです。</param>
    /// <returns>登録後のエンドポイントルートビルダーです。</returns>
    public static IEndpointRouteBuilder MapSpots(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapKawaPost<SearchLocationCandidatesUseCase>("/locations/search")
            .WithName("SearchLocationCandidates")
            .WithContractOpenApi<SearchLocationCandidates.Request, SearchLocationCandidates.Response>()
            .RequireAuthorization();
        endpoints.MapKawaPost<ListSpotsUseCase>("/spots/list")
            .WithName("ListSpots")
            .WithContractOpenApi<ListSpots.Request, ListSpots.Response>();
        endpoints.MapKawaPost<GetSpotUseCase>("/spots/get")
            .WithName("GetSpot")
            .WithContractOpenApi<GetSpot.Request, GetSpot.Response>();
        endpoints.MapKawaPost<CreateSpotUseCase>("/spots/create")
            .WithName("CreateSpot")
            .WithContractOpenApi<CreateSpot.Request, CreateSpot.Response>()
            .RequireAuthorization();
        endpoints.MapKawaPost<PreviewKmlImportUseCase>("/spots/import/kml/preview")
            .WithName("PreviewKmlImport")
            .WithContractOpenApi<PreviewKmlImport.Request, PreviewKmlImport.Response>()
            .RequireAuthorization();
        endpoints.MapKawaPost<ImportKmlSpotsUseCase>("/spots/import/kml")
            .WithName("ImportKmlSpots")
            .WithContractOpenApi<ImportKmlSpots.Request, ImportKmlSpots.Response>()
            .RequireAuthorization();
        endpoints.MapKawaPost<ExportKmlSpotsUseCase>("/spots/export/kml")
            .WithName("ExportKmlSpots")
            .WithContractOpenApi<ExportKmlSpots.Request, ExportKmlSpots.Response>();
        endpoints.MapKawaPost<ReassignSpotAreasUseCase>("/spots/reassign-areas")
            .WithName("ReassignSpotAreas")
            .WithContractOpenApi<ReassignSpotAreas.Request, ReassignSpotAreas.Response>()
            .RequireAuthorization();
        endpoints.MapKawaPost<UpdateSpotUseCase>("/spots/update")
            .WithName("UpdateSpot")
            .WithContractOpenApi<UpdateSpot.Request, UpdateSpot.Response>()
            .RequireAuthorization();
        endpoints.MapKawaPost<DeleteSpotUseCase>("/spots/delete")
            .WithName("DeleteSpot")
            .WithContractOpenApi<DeleteSpot.Request, DeleteSpot.Response>()
            .RequireAuthorization();

        return endpoints;
    }
}
