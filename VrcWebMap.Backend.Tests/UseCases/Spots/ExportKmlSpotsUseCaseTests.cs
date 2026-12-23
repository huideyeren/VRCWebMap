using System.Xml.Linq;
using VrcWebMap.Backend.Contracts.Spots;
using VrcWebMap.Backend.Models;
using VrcWebMap.Backend.Options;
using VrcWebMap.Backend.Tests.TestDoubles;
using VrcWebMap.Backend.UseCases.Spots;

namespace VrcWebMap.Backend.Tests.UseCases.Spots;

public sealed class ExportKmlSpotsUseCaseTests
{
    [Fact]
    public async Task Export_UsesJapanTimeForPeopleAndUtcForExtendedData()
    {
        var time = new DateTimeOffset(2026, 12, 24, 15, 1, 2, TimeSpan.Zero);
        var spot = new Spot(Guid.NewGuid(), "owner-user", "公園", 35, 139, 13, "説明", time);
        var useCase = new ExportKmlSpotsUseCase(new FakeSpotRepository(spot),
            FakeDiscordUserRepository.WithVRChatDisplayName("owner-user", "Karina"),
            new AppOptions { PublicBaseUrl = "https://maps.example.test" });

        var result = await useCase.ExecuteAsync(new ExportKmlSpots.Request([spot.Id]));
        var doc = XDocument.Parse(result.Value!.Content);
        XNamespace ns = "http://www.opengis.net/kml/2.2";
        var point = Assert.Single(doc.Descendants(ns + "Placemark"));
        Assert.Contains("登録日時: 2026-12-25 00:01:02 JST", point.Element(ns + "description")!.Value);
        var field = point.Descendants(ns + "Data").Single(x => (string?)x.Attribute("name") == "vrcwebmap:registeredAt");
        Assert.Equal("2026-12-24T15:01:02Z", field.Element(ns + "value")!.Value);
    }

    [Fact]
    public async Task ExecuteAsync_SelectedSpot_ExportsProvenanceAndDirectLink()
    {
        var spot = new Spot(Guid.NewGuid(), "owner-user", "井の頭公園駅", 35.697484, 139.582739, AreaCodes.Japan.Tokyo, "VRChatの聖地");
        var useCase = new ExportKmlSpotsUseCase(
            new FakeSpotRepository(spot),
            FakeDiscordUserRepository.WithVRChatDisplayName("owner-user", "Karina"),
            new AppOptions { PublicBaseUrl = "https://maps.example.test" });

        var result = await useCase.ExecuteAsync(new ExportKmlSpots.Request([spot.Id]));

        Assert.True(result.IsSuccess);
        Assert.Contains("出典: VRC Web Map", result.Value!.Content);
        Assert.Contains("登録日時: 不明", result.Value.Content);
        Assert.DoesNotContain("vrcwebmap:registeredAt", result.Value.Content);
        Assert.Contains("登録者: Karina", result.Value.Content);
        Assert.Contains($"https://maps.example.test/?spotId={spot.Id}", result.Value.Content);
        Assert.Contains(spot.Id.ToString(), result.Value.Content);
    }

    [Fact]
    public async Task ExecuteAsync_PublicBaseUrlWithPath_PreservesConfiguredPathInDirectLink()
    {
        var spot = new Spot(Guid.NewGuid(), "owner-user", "井の頭公園駅", 35.697484, 139.582739, AreaCodes.Japan.Tokyo, "VRChatの聖地");
        var useCase = new ExportKmlSpotsUseCase(
            new FakeSpotRepository(spot),
            FakeDiscordUserRepository.WithVRChatDisplayName("owner-user", "Karina"),
            new AppOptions { PublicBaseUrl = "https://maps.example.test/vrc-map/" });

        var result = await useCase.ExecuteAsync(new ExportKmlSpots.Request([spot.Id]));

        Assert.True(result.IsSuccess);
        Assert.Contains($"https://maps.example.test/vrc-map/?spotId={spot.Id}", result.Value!.Content);
    }

    [Fact]
    public async Task ExecuteAsync_RequestPublicBaseUrl_TakesPrecedenceOverLocalDevelopmentDefault()
    {
        var spot = new Spot(Guid.NewGuid(), "owner-user", "井の頭公園駅", 35.697484, 139.582739, AreaCodes.Japan.Tokyo, "VRChatの聖地");
        var useCase = new ExportKmlSpotsUseCase(
            new FakeSpotRepository(spot),
            FakeDiscordUserRepository.WithVRChatDisplayName("owner-user", "Karina"),
            new AppOptions { PublicBaseUrl = "http://localhost:5021" });

        var result = await useCase.ExecuteAsync(new ExportKmlSpots.Request([spot.Id], "https://maps.example.test"));

        Assert.True(result.IsSuccess);
        Assert.Contains($"https://maps.example.test/?spotId={spot.Id}", result.Value!.Content);
        Assert.DoesNotContain("localhost", result.Value.Content);
    }

    [Fact]
    public async Task ExecuteAsync_ExportsMarkerStylesLegendAndWorldPriority()
    {
        var normal = new Spot(Guid.NewGuid(), "owner-user", "通常", 35.681236, 139.767125, AreaCodes.Japan.Tokyo, "通常の説明");
        var place = new Spot(Guid.NewGuid(), "owner-user", "施設", 35.681336, 139.767125, AreaCodes.Japan.Tokyo, "施設の説明");
        var world = new Spot(Guid.NewGuid(), "owner-user", "ワールド", 35.681436, 139.767125, AreaCodes.Japan.Tokyo, "ワールドの説明");
        var repository = new FakeSpotRepository(normal, place, world);
        repository.UpsertPlaceInfo(new PlaceInfo(Guid.NewGuid(), place.Id, "owner-user", "施設情報", "東京都", "営業中"));
        repository.UpsertPlaceInfo(new PlaceInfo(Guid.NewGuid(), world.Id, "owner-user", "施設情報", "東京都", "営業中"));
        repository.AddWorld(new VRChatWorld(Guid.NewGuid(), world.Id, "owner-user", "wrld_123", "ワールド情報", 16, 32, "説明", true, false, false));
        var useCase = new ExportKmlSpotsUseCase(
            repository,
            FakeDiscordUserRepository.WithVRChatDisplayName("owner-user", "Karina"),
            new AppOptions { PublicBaseUrl = "https://maps.example.test" });

        var result = await useCase.ExecuteAsync(new ExportKmlSpots.Request([normal.Id, place.Id, world.Id]));

        Assert.True(result.IsSuccess);
        var document = XDocument.Parse(result.Value!.Content);
        Assert.Contains("通常Spot: 青", document.Descendants().Single(element => element.Name.LocalName == "Document").Element(document.Root!.Name.Namespace + "description")!.Value);
        Assert.Equal("ffbd822d", StyleColor(document, "spot-default"));
        Assert.Equal("ff2b84df", StyleColor(document, "spot-place"));
        Assert.Equal("ffb85076", StyleColor(document, "spot-world"));
        Assert.Equal("#spot-default", PlacemarkStyle(document, normal.Name));
        Assert.Equal("#spot-place", PlacemarkStyle(document, place.Name));
        Assert.Equal("#spot-world", PlacemarkStyle(document, world.Name));
    }

    private static string StyleColor(XDocument document, string styleId) =>
        document.Descendants()
            .Single(element => element.Name.LocalName == "Style" && (string?)element.Attribute("id") == styleId)
            .Descendants()
            .Single(element => element.Name.LocalName == "color")
            .Value;

    private static string PlacemarkStyle(XDocument document, string spotName) =>
        document.Descendants()
            .Single(element => element.Name.LocalName == "Placemark" && element.Elements().Any(child => child.Name.LocalName == "name" && child.Value == spotName))
            .Elements()
            .Single(element => element.Name.LocalName == "styleUrl")
            .Value;
}
