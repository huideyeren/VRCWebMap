using System.Net;
using Kawa.Abstractions;
using VrcWebMap.Backend.Services;
using VrcWebMap.Backend.Tests.TestDoubles;
using VrcWebMap.Backend.UseCases.Spots;
using VrcWebMap.Backend.UseCases.Users;

namespace VrcWebMap.Backend.Tests.UseCases.Spots;

public class SearchLocationCandidatesTests
{
    private sealed class Stub : HttpMessageHandler, IHttpClientFactory
    {
        public List<Uri> Requests { get; } = [];
        public HttpClient CreateClient(string name) => new(this, false) { BaseAddress = new Uri("https://example.org/search") };
        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
        {
            Requests.Add(request.RequestUri!);
            return Task.FromResult(new HttpResponseMessage(HttpStatusCode.OK)
            {
                Content = new StringContent("""
                    [{"display_name":"駅, 東京","lat":"-35.1234565","lon":"139.00000049"},
                     {"display_name":"範囲外","lat":"91","lon":"0"}]
                    """)
            });
        }
    }

    [Fact]
    public async Task RejectsUnauthorizedAndInvalidQueriesBeforeSending()
    {
        using var stub = new Stub();
        using var service = new NominatimLocationSearchService(stub, TimeProvider.System);
        foreach (var actor in new CurrentActor?[] { null, new("a", true, false) })
        {
            var useCase = new SearchLocationCandidatesUseCase(new FakeCurrentActorAccessor(actor), service);
            Assert.Equal(KawaErrorKind.Forbidden, (await useCase.ExecuteAsync(new("駅"))).Error!.Kind);
        }
        var writer = new SearchLocationCandidatesUseCase(new FakeCurrentActorAccessor(new("a", false, true)), service);
        foreach (var query in new[] { " ", new string('a', 201), "a\nb" })
            Assert.Equal(KawaErrorKind.Validation, (await writer.ExecuteAsync(new(query))).Error!.Kind);
        Assert.Empty(stub.Requests);
    }

    private sealed class Clock : TimeProvider
    {
        public long Now { get; set; }
        public override long GetTimestamp() => Now;
    }

    [Fact]
    public async Task SharesCacheAndThrottleBetweenWriters()
    {
        using var stub = new Stub();
        var clock = new Clock();
        using var service = new NominatimLocationSearchService(stub, clock);
        SearchLocationCandidatesUseCase Writer(string id) => new(new FakeCurrentActorAccessor(new(id, false, true)), service);
        var result = await Writer("a").ExecuteAsync(new(" 駅&公園 "));
        var item = Assert.Single(result.Value!.Candidates);
        Assert.Equal("駅", item.Name);
        Assert.Equal(-35.123457, item.Latitude);
        Assert.Equal(139, item.Longitude);
        Assert.True((await Writer("b").ExecuteAsync(new("駅&公園"))).IsSuccess);
        Assert.Equal(KawaErrorKind.ResourceExhausted, (await Writer("b").ExecuteAsync(new("別"))).Error!.Kind);
        Assert.Contains("%26", Assert.Single(stub.Requests).Query);
        clock.Now = clock.TimestampFrequency;
        Assert.True((await Writer("b").ExecuteAsync(new("別"))).IsSuccess);
        Assert.Equal(2, stub.Requests.Count);
    }
}
