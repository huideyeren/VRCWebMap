# KML transfer polish design

## Goal

Make KML transfer safer to operate, preserve the map's marker meaning in exported KML, and retain the source filename on imported Spots.

## Export selection

The KML export panel adds a `選択をクリア` button next to the export action. The button replaces the selected Spot ID set with an empty set. It is disabled when there is no selection or while an export is running. The export action remains disabled until at least one Spot is selected.

## Exported marker colors and legend

`ExportKmlSpotsUseCase` writes three document-scoped KML styles and gives each Placemark the matching `styleUrl`.

| Map meaning | Existing map color | KML style |
| --- | --- | --- |
| Normal Spot | `#2d82bd` | `spot-default` |
| Has place information | `#df842b` | `spot-place` |
| Has a VRChat world | `#7650b8` | `spot-world` |

The existing map priority remains unchanged: a Spot with both place information and a VRChat world is exported as `spot-world`. KML colors use the required `aabbggrr` encoding. The KML Document description also contains a Japanese legend so clients that do not render custom icon colors still show the meaning.

The export use case receives the marker classification in its request. The web client derives the class from the same `hasVRChatWorld` / `hasPlaceInfo` fields used by the map icon.

## Import provenance

The KML parser derives a source label using `Path.GetFileNameWithoutExtension(request.FileName)`. Each imported Spot description appends a separate Markdown-compatible line:

```text
出典KML: <source label>
```

The incoming Placemark description is preserved. If it is missing, the existing fallback description is used before appending provenance. Preview and duplicate matching use the same enriched description that will be saved.

## Validation and tests

- Frontend test: clearing selection is represented by an empty set and export sends each selected Spot's marker class.
- Export use-case test: KML contains the three styles, the document legend, and correct style selection with the world-priority rule.
- Import use-case test: `.kml` and `.kmz` filename extensions are removed and the source line is appended without replacing the original description.
- Run backend tests, frontend tests, typecheck, and production build before publishing a new beta image.

## Scope

No automatic import to OpenStreetMap is added. Existing source URL, registrant, and near-duplicate confirmation behavior remains unchanged.
