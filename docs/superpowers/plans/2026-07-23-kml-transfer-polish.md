# KML移行・出力の操作性改善 実装計画

> **エージェント作業者向け:** この計画を実装するときは、`superpowers:subagent-driven-development` または `superpowers:executing-plans` を使い、タスク単位で進めます。各手順のチェックボックスを更新します。

**目的:** KML出力の選択操作、色付きピンと凡例の出力、取込元ファイル名の記録を追加します。

**構成:** `ExportKmlSpotsUseCase` が保存済みのVRChatワールド・施設情報との関連からピン種別を判定します。`KmlSpotImportParser` が取込時の概要へ出典を付けます。Reactの `KmlTransferPanel` は画面上だけの選択状態を扱います。

**技術要素:** ASP.NET Core、Kawa UseCase、C# `System.Xml.Linq`、React、TypeScript、xUnit、Nodeテストランナー。

## 共通の制約

- 50m以内を距離だけで判定する既存の重複確認は維持します。
- Placemark内の出典URLと登録者名は維持します。
- 色の優先順位は、VRChatワールドあり（紫）、施設情報あり（橙）、通常（青）です。
- KMLの色表現は `aabbggrr` 形式で、青 `ffbd822d`、橙 `ff2b84df`、紫 `ffb85076` を使います。
- OpenStreetMapへの自動投稿は追加しません。
- Docker Hubの `latest` は更新しません。

---

### タスク1: KMLへピン色と凡例を出力する

**対象ファイル:**

- 変更: `UseCases/Spots/ExportKmlSpotsUseCase.cs`
- 変更: `VrcWebMap.Backend.Tests/UseCases/Spots/ExportKmlSpotsUseCaseTests.cs`

**入出力:**

- 使用: `ISpotRepository.ListWorlds()` と `ISpotRepository.ListPlaceInfos()`。
- 作成: `spot-default`、`spot-place`、`spot-world` のKMLスタイルと、Placemarkごとの `styleUrl`。

- [ ] **手順1: 失敗する出力テストを書く**

```csharp
Assert.Contains("通常Spot: 青", result.Value!.Content);
Assert.Contains("ffbd822d", result.Value.Content);
Assert.Contains("ff2b84df", result.Value.Content);
Assert.Contains("ffb85076", result.Value.Content);
Assert.Contains("#spot-world", result.Value.Content);
```

- [ ] **手順2: 失敗を確認する**

```bash
dotnet test VrcWebMap.Backend.Tests/VrcWebMap.Backend.Tests.csproj --no-restore -p:RestorePackagesPath=/private/tmp/nuget-packages --filter FullyQualifiedName~ExportKmlSpotsUseCaseTests
```

期待結果: 現状はスタイルと凡例がないため失敗します。

- [ ] **手順3: 保存済みの関連情報からスタイルを判定する実装を書く**

```csharp
var worldSpotIds = spots.ListWorlds().Where(world => world.SpotId is not null)
    .Select(world => world.SpotId!.Value).ToHashSet();
var placeSpotIds = spots.ListPlaceInfos().Select(placeInfo => placeInfo.SpotId).ToHashSet();
string StyleFor(Spot spot) => worldSpotIds.Contains(spot.Id) ? "spot-world"
    : placeSpotIds.Contains(spot.Id) ? "spot-place" : "spot-default";
```

KML Document内でPlacemarkより前に3種類の `Style` と日本語凡例を追加します。各Placemarkには `styleUrl` を追加します。

- [ ] **手順4: テスト成功を確認する**

手順2と同じコマンドを実行します。期待結果: PASS。

- [ ] **手順5: コミットする**

```bash
git add UseCases/Spots/ExportKmlSpotsUseCase.cs VrcWebMap.Backend.Tests/UseCases/Spots/ExportKmlSpotsUseCaseTests.cs
git commit -m "feat: export KML marker styles"
```

### タスク2: 取込概要へ拡張子なしのKMLファイル名を追記する

**対象ファイル:**

- 変更: `UseCases/Spots/KmlSpotImportParser.cs`
- 変更: `VrcWebMap.Backend.Tests/UseCases/Spots/KmlImportUseCaseTests.cs`

**入出力:**

- 使用: `Parse(string fileName, string contentBase64, int defaultAreaCode)`。
- 作成: すべての候補概要の末尾にある `出典KML: <拡張子なしのファイル名>`。

- [ ] **手順1: KMLとKMZの失敗テストを書く**

```csharp
Assert.EndsWith("出典KML: 観光地", spot.Description);
Assert.EndsWith("出典KML: my-map", Assert.Single(result.Value!.Items).Description);
```

- [ ] **手順2: 失敗を確認する**

```bash
dotnet test VrcWebMap.Backend.Tests/VrcWebMap.Backend.Tests.csproj --no-restore -p:RestorePackagesPath=/private/tmp/nuget-packages --filter FullyQualifiedName~KmlImportUseCaseTests
```

期待結果: 現状は概要にファイル名が無いため失敗します。

- [ ] **手順3: parser内で概要を追記する**

```csharp
var sourceLabel = Path.GetFileNameWithoutExtension(fileName).Trim();
description = $"{description.Trim()}\n\n出典KML: {sourceLabel}";
```

`ParseKml` へ `sourceLabel` を渡し、既存の概要なし用フォールバックの後、検証の前に追記します。これによりPreview、重複判定、保存処理で同じ概要を使います。

- [ ] **手順4: テスト成功を確認する**

手順2と同じコマンドを実行します。期待結果: PASS。

- [ ] **手順5: コミットする**

```bash
git add UseCases/Spots/KmlSpotImportParser.cs VrcWebMap.Backend.Tests/UseCases/Spots/KmlImportUseCaseTests.cs
git commit -m "feat: retain KML source filename on import"
```

### タスク3: 全選択と選択クリアを追加する

**対象ファイル:**

- 変更: `src/main.tsx`
- 変更: `src/kml-export.test.mjs`

**入出力:**

- 使用: `KmlTransferPanel` の `spots` と `selectedSpotIds`。
- 作成: `selectAllSpotExports()` と `clearSpotExportSelection()`。

- [ ] **手順1: 失敗するUIテストを書く**

```javascript
assert.match(source, /function selectAllSpotExports\(\)[\s\S]*setSelectedSpotIds\(new Set\(spots\.map\(spot => spot\.id\)\)\)/);
assert.match(source, /function clearSpotExportSelection\(\)[\s\S]*setSelectedSpotIds\(new Set\(\)\)/);
assert.match(source, /全選択/);
assert.match(source, /選択をクリア/);
```

- [ ] **手順2: 失敗を確認する**

```bash
node --test src/kml-export.test.mjs
```

期待結果: 現状はハンドラーとボタンがないため失敗します。

- [ ] **手順3: 選択操作を実装する**

```tsx
function selectAllSpotExports() {
    setSelectedSpotIds(new Set(spots.map(spot => spot.id)));
}

function clearSpotExportSelection() {
    setSelectedSpotIds(new Set());
}
```

出力ボタンの横に `全選択` と `選択をクリア` を追加します。出力中は両方を無効にし、全選択済みなら全選択、未選択ならクリアを無効にします。

- [ ] **手順4: テスト成功を確認する**

手順2と同じコマンドを実行します。期待結果: PASS。

- [ ] **手順5: コミットする**

```bash
git add src/main.tsx src/kml-export.test.mjs
git commit -m "feat: add KML export selection controls"
```

### タスク4: 全体検証とbeta公開

**対象ファイル:**

- 変更: 追加のソース変更はありません。

**入出力:**

- 使用: タスク1から3の変更。
- 作成: 利用者が明示的に公開を依頼した場合のみ、`huideyeren/vrcwebmap-backend:beta` のマルチアーキテクチャイメージ。

- [ ] **手順1: 全体検証を実行する**

```bash
dotnet test VrcWebMap.Backend.Tests/VrcWebMap.Backend.Tests.csproj --no-restore -p:RestorePackagesPath=/private/tmp/nuget-packages
pnpm test
pnpm typecheck
pnpm build
git diff --check
```

期待結果: テスト、型検査、ビルド、空白検査がすべて成功します。

- [ ] **手順2: コミットと作業ツリーを確認する**

```bash
git log --oneline -4
git status --short
```

期待結果: 作業ツリーがクリーンで、今回の機能コミットが確認できます。

- [ ] **手順3: 明示的な依頼後だけbetaを公開する**

```bash
docker buildx build --builder vrcwebmap-multiarch --platform linux/amd64,linux/arm64 -t huideyeren/vrcwebmap-backend:beta --push .
docker buildx imagetools inspect huideyeren/vrcwebmap-backend:beta
```

期待結果: `linux/amd64` と `linux/arm64` の両方が含まれ、`latest` は更新しません。

## 自己確認

- タスク1が色、凡例、紫優先を扱います。
- タスク2が拡張子を除いた出典KML名をPreviewと保存結果へ付けます。
- タスク3が表示中のSpotに対する全選択とクリアを扱います。
- タスク4が全体検証とbetaのみの公開条件を扱います。
