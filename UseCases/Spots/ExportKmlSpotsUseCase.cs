using System.Xml.Linq;
using Kawa.Abstractions;
using VrcWebMap.Backend.Contracts.Spots;
using VrcWebMap.Backend.Models;
using VrcWebMap.Backend.Options;
using VrcWebMap.Backend.UseCases.Resources;
using VrcWebMap.Backend.UseCases.Users;

namespace VrcWebMap.Backend.UseCases.Spots;

public sealed class ExportKmlSpotsUseCase(ISpotRepository spots, IDiscordUserRepository users, AppOptions options)
    : IUseCase<ExportKmlSpots.Request, ExportKmlSpots.Response>
{
    public Task<KawaResult<ExportKmlSpots.Response>> ExecuteAsync(ExportKmlSpots.Request request, CancellationToken cancellationToken = default)
    {
        var publicBaseUrl = string.IsNullOrWhiteSpace(request.PublicBaseUrl) ? options.PublicBaseUrl : request.PublicBaseUrl;
        if (!Uri.TryCreate(publicBaseUrl, UriKind.Absolute, out var baseUri) || baseUri.Scheme is not ("http" or "https"))
            return Task.FromResult(KawaResult<ExportKmlSpots.Response>.Failure(new(KawaErrorKind.Validation, "App:PublicBaseUrl は絶対 HTTP(S) URL を設定してください。")));

        var byId = spots.List().ToDictionary(spot => spot.Id);
        var selected = request.SpotIds.Distinct().Where(byId.ContainsKey).Select(id => byId[id]).ToArray();
        var missing = request.SpotIds.Distinct().Where(id => !byId.ContainsKey(id)).ToArray();
        var mapper = new PublicResourceMapper(users.List(), null);
        XNamespace kml = "http://www.opengis.net/kml/2.2";
        var worldSpotIds = spots.ListWorlds()
            .Where(world => world.SpotId is not null)
            .Select(world => world.SpotId!.Value)
            .ToHashSet();
        var placeSpotIds = spots.ListPlaceInfos().Select(placeInfo => placeInfo.SpotId).ToHashSet();

        string StyleFor(Spot spot) => worldSpotIds.Contains(spot.Id)
            ? "spot-world"
            : placeSpotIds.Contains(spot.Id)
                ? "spot-place"
                : "spot-default";

        XElement Style(string id, string color) => new(
            kml + "Style",
            new XAttribute("id", id),
            new XElement(kml + "IconStyle", new XElement(kml + "color", color)));

        static string RegistrationTime(Spot spot) =>
            spot.RegisteredAt?.ToOffset(TimeSpan.FromHours(9))
                .ToString("yyyy-MM-dd HH:mm:ss 'JST'", System.Globalization.CultureInfo.InvariantCulture) ?? "不明";

        var placemarks = selected.Select(spot => new XElement(
            kml + "Placemark",
            new XElement(kml + "name", spot.Name),
            new XElement(kml + "styleUrl", $"#{StyleFor(spot)}"),
            new XElement(kml + "description", $"{spot.Description}\n\n出典: VRC Web Map\n登録者: {mapper.ResolveDisplayName(spot.RegisteredByUserId)}\n登録日時: {RegistrationTime(spot)}\n元Spot: {publicBaseUrl.TrimEnd('/')}/?spotId={spot.Id}"),
            new XElement(kml + "ExtendedData",
                new XElement(kml + "Data",
                    new XAttribute("name", "vrcwebmap:spotId"),
                    new XElement(kml + "value", spot.Id)),
                spot.RegisteredAt is { } registeredAt
                    ? new XElement(kml + "Data",
                        new XAttribute("name", "vrcwebmap:registeredAt"),
                        new XElement(kml + "value", registeredAt.UtcDateTime))
                    : null),
            new XElement(kml + "Point",
                new XElement(kml + "coordinates", $"{spot.Longitude},{spot.Latitude},0"))));
        var document = new XDocument(
            new XDeclaration("1.0", "UTF-8", null),
            new XElement(kml + "kml",
                new XElement(kml + "Document",
                    new XElement(kml + "description", "凡例:\n通常Spot: 青 (#2d82bd)\n施設情報あり: 橙 (#df842b)\nVRChatワールドあり: 紫 (#7650b8)"),
                    Style("spot-default", "ffbd822d"),
                    Style("spot-place", "ff2b84df"),
                    Style("spot-world", "ffb85076"),
                    placemarks)));

        return Task.FromResult(KawaResult<ExportKmlSpots.Response>.Success(new("VrcWebMap-spots.kml", document.ToString(), missing)));
    }
}
