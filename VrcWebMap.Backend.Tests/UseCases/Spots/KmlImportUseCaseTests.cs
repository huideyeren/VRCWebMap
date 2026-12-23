using System.IO.Compression;
using System.Text;
using Kawa.Abstractions;
using VrcWebMap.Backend.Contracts.Spots;
using VrcWebMap.Backend.Models;
using VrcWebMap.Backend.Tests.TestDoubles;
using VrcWebMap.Backend.UseCases.Spots;
using VrcWebMap.Backend.UseCases.Users;

namespace VrcWebMap.Backend.Tests.UseCases.Spots;

public sealed class KmlImportUseCaseTests
{
    [Fact]
    public async Task NullIsland_RequiresExplicitSelectionAndKeepsOceanAfterRepair()
    {
        var repo = new FakeSpotRepository();
        var actor = Writer("admin", true);
        var map = TestMap();
        var file = ToBase64("<kml><Placemark><name>ヌル島</name><Point><coordinates>0,0</coordinates></Point></Placemark></kml>");
        const int ocean = AreaCodes.Overseas.Ocean;
        var preview = await new PreviewKmlImportUseCase(repo, actor, map)
            .ExecuteAsync(new("ocean.kml", file, ocean));
        var item = Assert.Single(preview.Value!.Items);
        Assert.False(item.IsSelectedByDefault);
        Assert.Equal(ocean, item.AreaCode);

        var imported = await new ImportKmlSpotsUseCase(repo,
            FakeDiscordUserRepository.WithVRChatDisplayName("admin", "Admin"), actor, map)
            .ExecuteAsync(new("ocean.kml", file, ocean, [item.SourceIndex], []));
        Assert.Equal(ocean, Assert.Single(imported.Value!.Spots).AreaCode);
        var repair = await new ReassignSpotAreasUseCase(repo, actor, map).ExecuteAsync(new());
        Assert.Empty(repair.Value!.Candidates);
        Assert.Equal(ocean, Assert.Single(repo.List()).AreaCode);
    }

    [Fact]
    public async Task Import_UsesSameResolvedAreaAsPreviewAndFlagsFallback()
    {
        var repo = new FakeSpotRepository();
        var actor = Writer("general-user", false);
        var map = TestMap();
        var file = ToBase64(SampleKml());
        var preview = await new PreviewKmlImportUseCase(repo, actor, map)
            .ExecuteAsync(new("test.kml", file, 13));
        var candidate = Assert.Single(preview.Value!.Items);
        Assert.Equal(14, candidate.AreaCode);
        Assert.True(candidate.IsSelectedByDefault);
        var fallback = await new PreviewKmlImportUseCase(repo, actor, map)
            .ExecuteAsync(new("test.kml", ToBase64(SampleKml().Replace("139.58", "141.58")), 13));
        var unknown = Assert.Single(fallback.Value!.Items);
        Assert.False(unknown.IsSelectedByDefault);
        Assert.Equal(13, unknown.AreaCode);
        var result = await new ImportKmlSpotsUseCase(repo,
            FakeDiscordUserRepository.WithVRChatDisplayName("general-user", "General"), actor, map)
            .ExecuteAsync(new("test.kml", file, 13, [0], []));
        Assert.Equal(14, Assert.Single(result.Value!.Spots).AreaCode);
    }

    private static AreaBoundaries TestMap() => new(new MemoryStream(
        "[[14,[[[139,35],[140,35],[140,36],[139,36],[139,35]],[[139.1,35.1],[139.2,35.1],[139.2,35.2],[139.1,35.2],[139.1,35.1]]]]]"u8.ToArray()));

    [Fact]
    public async Task AreaRepair_RequiresAdminAndExactSelection()
    {
        var map = TestMap();
        Assert.Null(map.Resolve(35.15, 139.15));
        Assert.Null(map.Resolve(35, 139.5));
        var spot = new Spot(Guid.NewGuid(), "owner", "駅", 35.5, 139.5, 13, "出典KML: test");
        var repo = new FakeSpotRepository(spot);
        var useCase = new ReassignSpotAreasUseCase(repo, Writer("admin", true), map);
        var change = Assert.Single((await useCase.ExecuteAsync(new())).Value!.Candidates);
        Assert.False((await new ReassignSpotAreasUseCase(repo, Writer("user", false), map)
            .ExecuteAsync(new([change]))).IsSuccess);
        Assert.Equal(1, (await useCase.ExecuteAsync(new([change with { NewAreaCode = 27 }]))).Value!.Skipped);
        Assert.Equal(spot, Assert.Single(repo.List()));
        Assert.Equal(1, (await useCase.ExecuteAsync(new([change]))).Value!.Updated);
        Assert.Equal(spot with { AreaCode = 14 }, Assert.Single(repo.List()));
        Assert.Empty((await useCase.ExecuteAsync(new())).Value!.Candidates);
    }

    [Fact]
    public void FindNearDuplicates_AtExactlyFiftyMeters_ReturnsExistingSpot()
    {
        var candidate = new PreviewKmlImport.KmlImportSpotCandidate(
            SourceIndex: 0,
            Name: "候補",
            Description: "説明",
            Latitude: 35.681236,
            Longitude: 139.767125,
            AreaCode: AreaCodes.Japan.Tokyo,
            IsSelectedByDefault: true,
            NearbySpots: [],
            Warnings: []);
        var existing = SpotAtDistance(candidate.Latitude, candidate.Longitude, 50.0);

        var matches = KmlSpotDuplicateMatcher.FindNearDuplicates(candidate, [existing]);

        var match = Assert.Single(matches);
        Assert.Equal(existing.Id, match.Id);
        Assert.InRange(match.DistanceMeters, 49.99, 50.01);
    }

    [Fact]
    public void FindNearDuplicates_BeyondFiftyMeters_ReturnsNoSpot()
    {
        var candidate = new PreviewKmlImport.KmlImportSpotCandidate(
            SourceIndex: 0,
            Name: "候補",
            Description: "説明",
            Latitude: 35.681236,
            Longitude: 139.767125,
            AreaCode: AreaCodes.Japan.Tokyo,
            IsSelectedByDefault: true,
            NearbySpots: [],
            Warnings: []);
        var existing = SpotAtDistance(candidate.Latitude, candidate.Longitude, 50.1);

        Assert.Empty(KmlSpotDuplicateMatcher.FindNearDuplicates(candidate, [existing]));
    }

    [Fact]
    public async Task Preview_Writer_AnnotatesNearbyCandidateAndDeselectsItByDefault()
    {
        var existing = new Spot(
            Guid.NewGuid(),
            "existing-user",
            "既存 Spot",
            35.697484,
            139.582739,
            AreaCodes.Japan.Tokyo,
            "既存 Spot の説明");
        var useCase = new PreviewKmlImportUseCase(
            new FakeSpotRepository(existing),
            Writer("general-user", isAdmin: false));

        var result = await useCase.ExecuteAsync(new PreviewKmlImport.Request(
            "spots.kml",
            ToBase64(SampleKml()),
            AreaCodes.Japan.Tokyo));

        Assert.True(result.IsSuccess);
        var item = Assert.Single(result.Value!.Items);
        Assert.False(item.IsSelectedByDefault);
        var nearby = Assert.Single(item.NearbySpots);
        Assert.Equal(existing.Id, nearby.Id);
    }

    [Fact]
    public async Task Preview_KmlPoint_ReturnsCandidateWithLongitudeLatitudeOrder()
    {
        var useCase = CreatePreviewUseCase(isAdmin: true);

        var result = await useCase.ExecuteAsync(new PreviewKmlImport.Request(
            "spots.kml",
            ToBase64(SampleKml()),
            AreaCodes.Japan.Tokyo));

        Assert.True(result.IsSuccess);
        var item = Assert.Single(result.Value!.Items);
        Assert.Equal("井の頭公園駅", item.Name);
        Assert.Equal(35.697484, item.Latitude);
        Assert.Equal(139.582739, item.Longitude);
        Assert.Equal(AreaCodes.Japan.Tokyo, item.AreaCode);
    }

    [Fact]
    public async Task Preview_KmlFile_AppendsExtensionFreeSourceNameToDescription()
    {
        var useCase = CreatePreviewUseCase(isAdmin: true);

        var result = await useCase.ExecuteAsync(new PreviewKmlImport.Request(
            "観光地.kml",
            ToBase64(SampleKml()),
            AreaCodes.Japan.Tokyo));

        Assert.True(result.IsSuccess);
        var item = Assert.Single(result.Value!.Items);
        Assert.Equal("VRChatの聖地\n\n出典KML: 観光地", item.Description);
    }

    [Fact]
    public async Task Preview_KmzFile_AppendsExtensionFreeSourceNameToDescription()
    {
        var useCase = CreatePreviewUseCase(isAdmin: true);

        var result = await useCase.ExecuteAsync(new PreviewKmlImport.Request(
            "観光地マップ.kmz",
            Convert.ToBase64String(SampleKmz()),
            AreaCodes.Japan.Tokyo));

        Assert.True(result.IsSuccess);
        Assert.EndsWith("出典KML: 観光地マップ", Assert.Single(result.Value!.Items).Description);
    }

    [Fact]
    public async Task Preview_ActorWithoutVRChatDisplayName_ReturnsForbidden()
    {
        var useCase = new PreviewKmlImportUseCase(
            new FakeSpotRepository(),
            new FakeCurrentActorAccessor(new CurrentActor("general-user", IsAdmin: false, HasVRChatDisplayName: false)));

        var result = await useCase.ExecuteAsync(new PreviewKmlImport.Request(
            "spots.kml",
            ToBase64(SampleKml()),
            AreaCodes.Japan.Tokyo));

        Assert.True(result.IsFailure);
        Assert.NotNull(result.Error);
        Assert.Equal(KawaErrorKind.Forbidden, result.Error.Kind);
    }

    [Fact]
    public async Task Import_Writer_CreatesOnlySelectedSpots()
    {
        var repository = new FakeSpotRepository();
        var useCase = new ImportKmlSpotsUseCase(
            repository,
            FakeDiscordUserRepository.WithVRChatDisplayName("general-user", "General"),
            Writer("general-user", isAdmin: false));

        var result = await useCase.ExecuteAsync(new ImportKmlSpots.Request(
            "spots.kml",
            ToBase64(SampleKml()),
            AreaCodes.Japan.Tokyo,
            [0],
            []));

        Assert.True(result.IsSuccess);
        var spot = Assert.Single(result.Value!.Spots);
        Assert.NotNull(spot.RegisteredAt);
        Assert.Equal(spot.RegisteredAt, Assert.Single(repository.SavedSpots).RegisteredAt);
        Assert.Equal("General", spot.RegisteredByDisplayName);
        Assert.True(spot.CanEdit);
        Assert.Equal("井の頭公園駅", spot.Name);
        Assert.Equal(35.697484, spot.Latitude);
        Assert.Equal(139.582739, spot.Longitude);
        Assert.Equal(AreaCodes.Japan.Tokyo, spot.AreaCode);
        Assert.True(repository.Exists(spot.Id));
        Assert.Equal("general-user", Assert.Single(repository.SavedSpots).RegisteredByUserId);
    }

    [Fact]
    public async Task Import_UnconfirmedNearbySpot_ReturnsReconfirmationWithoutSaving()
    {
        var existing = new Spot(
            Guid.NewGuid(),
            "existing-user",
            "既存 Spot",
            35.697484,
            139.582739,
            AreaCodes.Japan.Tokyo,
            "既存 Spot の説明");
        var repository = new FakeSpotRepository(existing);
        var useCase = new ImportKmlSpotsUseCase(
            repository,
            FakeDiscordUserRepository.WithVRChatDisplayName("general-user", "General"),
            Writer("general-user", isAdmin: false));

        var result = await useCase.ExecuteAsync(new ImportKmlSpots.Request(
            "spots.kml",
            ToBase64(SampleKml()),
            AreaCodes.Japan.Tokyo,
            [0],
            []));

        Assert.True(result.IsSuccess);
        Assert.Empty(result.Value!.Spots);
        var item = Assert.Single(result.Value.ReconfirmationRequiredItems);
        Assert.Equal(0, item.SourceIndex);
        Assert.Equal(existing.Id, Assert.Single(item.NearbySpots).Id);
        Assert.Empty(repository.SavedSpots);
    }

    [Fact]
    public async Task Import_ConfirmedNearbySpot_CreatesSpot()
    {
        var existing = new Spot(
            Guid.NewGuid(),
            "existing-user",
            "既存 Spot",
            35.697484,
            139.582739,
            AreaCodes.Japan.Tokyo,
            "既存 Spot の説明");
        var repository = new FakeSpotRepository(existing);
        var useCase = new ImportKmlSpotsUseCase(
            repository,
            FakeDiscordUserRepository.WithVRChatDisplayName("general-user", "General"),
            Writer("general-user", isAdmin: false));

        var result = await useCase.ExecuteAsync(new ImportKmlSpots.Request(
            "spots.kml",
            ToBase64(SampleKml()),
            AreaCodes.Japan.Tokyo,
            [0],
            [new ImportKmlSpots.NearDuplicateConfirmation(0, [existing.Id])]));

        Assert.True(result.IsSuccess);
        Assert.Single(result.Value!.Spots);
        Assert.Empty(result.Value.ReconfirmationRequiredItems);
    }

    [Fact]
    public async Task Import_DuplicateConfirmationForCandidate_ReturnsValidation()
    {
        var useCase = new ImportKmlSpotsUseCase(
            new FakeSpotRepository(),
            FakeDiscordUserRepository.WithVRChatDisplayName("general-user", "General"),
            Writer("general-user", isAdmin: false));

        var result = await useCase.ExecuteAsync(new ImportKmlSpots.Request(
            "spots.kml",
            ToBase64(SampleKml()),
            AreaCodes.Japan.Tokyo,
            [0],
            [
                new ImportKmlSpots.NearDuplicateConfirmation(0, []),
                new ImportKmlSpots.NearDuplicateConfirmation(0, [])
            ]));

        Assert.True(result.IsFailure);
        Assert.Equal(KawaErrorKind.Validation, result.Error!.Kind);
    }

    [Fact]
    public async Task Preview_UnsupportedPolygon_ReportsUnsupportedCount()
    {
        var useCase = CreatePreviewUseCase(isAdmin: true);

        var result = await useCase.ExecuteAsync(new PreviewKmlImport.Request(
            "polygon.kml",
            ToBase64("""
                <?xml version="1.0" encoding="UTF-8"?>
                <kml xmlns="http://www.opengis.net/kml/2.2">
                  <Document>
                    <Placemark>
                      <name>未対応ポリゴン</name>
                      <Polygon><outerBoundaryIs><LinearRing><coordinates>139,35 140,35 140,36 139,35</coordinates></LinearRing></outerBoundaryIs></Polygon>
                    </Placemark>
                  </Document>
                </kml>
                """),
            AreaCodes.Japan.Tokyo));

        Assert.True(result.IsSuccess);
        Assert.Empty(result.Value!.Items);
        Assert.Equal(1, result.Value.UnsupportedPlacemarkCount);
    }

    [Fact]
    public async Task Preview_MoreThanOldLimit_ReturnsAllPointPlacemarks()
    {
        var useCase = CreatePreviewUseCase(isAdmin: true);

        var result = await useCase.ExecuteAsync(new PreviewKmlImport.Request(
            "many-spots.kml",
            ToBase64(ManyPointPlacemarksKml(498)),
            AreaCodes.Japan.Tokyo));

        Assert.True(result.IsSuccess);
        Assert.Equal(498, result.Value!.Items.Length);
        Assert.DoesNotContain(result.Value.Warnings, warning => warning.Contains("先頭", StringComparison.Ordinal));
    }

    private static PreviewKmlImportUseCase CreatePreviewUseCase(bool isAdmin) =>
        new(new FakeSpotRepository(), Writer(isAdmin ? "admin-user" : "general-user", isAdmin));

    private static FakeCurrentActorAccessor Writer(string userId, bool isAdmin) =>
        new(new CurrentActor(userId, isAdmin, HasVRChatDisplayName: true));

    private static string SampleKml() =>
        """
        <?xml version="1.0" encoding="UTF-8"?>
        <kml xmlns="http://www.opengis.net/kml/2.2">
          <Document>
            <Placemark>
              <name>井の頭公園駅</name>
              <description><![CDATA[<p>VRChatの聖地</p>]]></description>
              <Point>
                <coordinates>139.5827385,35.69748449,0</coordinates>
              </Point>
            </Placemark>
          </Document>
        </kml>
        """;

    private static string ManyPointPlacemarksKml(int count)
    {
        var builder = new StringBuilder();
        builder.AppendLine("""
            <?xml version="1.0" encoding="UTF-8"?>
            <kml xmlns="http://www.opengis.net/kml/2.2">
              <Document>
            """);

        for (var index = 0; index < count; index++)
        {
            // 添付された Google My Maps 相当の件数を再現するため、
            // 旧上限 200 を大きく超える Point Placemark を生成します。
            builder.AppendLine($"""
                    <Placemark>
                      <name>Spot {index + 1}</name>
                      <description>Generated KML spot {index + 1}</description>
                      <Point>
                        <coordinates>{139.0 + index * 0.0001:0.####},{35.0 + index * 0.0001:0.####},0</coordinates>
                      </Point>
                    </Placemark>
                """);
        }

        builder.AppendLine("""
              </Document>
            </kml>
            """);
        return builder.ToString();
    }

    private static byte[] SampleKmz()
    {
        using var memory = new MemoryStream();
        using (var archive = new ZipArchive(memory, ZipArchiveMode.Create, leaveOpen: true))
        {
            var entry = archive.CreateEntry("doc.kml");
            using var writer = new StreamWriter(entry.Open(), Encoding.UTF8);
            writer.Write(SampleKml());
        }

        return memory.ToArray();
    }

    private static string ToBase64(string value) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes(value));

    private static Spot SpotAtDistance(double latitude, double longitude, double meters)
    {
        // A northward move keeps the test's expected surface distance independent of longitude.
        var latitudeOffset = meters / 6_371_008.8 * 180 / Math.PI;
        return new Spot(
            Guid.NewGuid(),
            "existing-user",
            "既存 Spot",
            latitude + latitudeOffset,
            longitude,
            AreaCodes.Japan.Tokyo,
            "既存 Spot の説明");
    }
}
