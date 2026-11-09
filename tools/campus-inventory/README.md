This is the dependency-free inventory adapter from the Forge QGIS workspace, carried into the application repository. It validates Buildings → EntranceBuildingAccess → Entrances, preserves shared doorway identity and null values, and exports ordinary WGS84 GeoJSON. Node.js 22 or newer is required.

From the repository root:

```powershell
node tools/campus-inventory/scripts/inventory.mjs validate --snapshot tools/campus-inventory/data/snapshots/airtable-20261028T214603554Z.json
node tools/campus-inventory/scripts/inventory.mjs query --snapshot tools/campus-inventory/data/snapshots/airtable-20261028T214603554Z.json --building Richards_Hall
node tools/campus-inventory/scripts/inventory.mjs export --snapshot tools/campus-inventory/data/snapshots/airtable-20261028T214603554Z.json
node --test tools/campus-inventory/tests/*.test.mjs
```

The export command publishes a complete immutable candidate release under `tools/campus-inventory/data/exports/` and changes its `latest.json` pointer only after validation and successful writes. This directory is ignored by Git. The snapshot contains only the selected inventory fields, without credentials. The normalizer and GET-only Airtable reader are reused unchanged from `forge-work/qgis-campus-map/src/`; CLI regression fixtures now point to the corrected October 28 capture.

An optional fresh read requires `AIRTABLE_TOKEN` in the terminal environment, restricted to records-read access for Forge Campus Data:

```powershell
node tools/campus-inventory/scripts/inventory.mjs sync
```

No command writes to Airtable. Missing credentials, malformed data and fetch failures stop the read; they never silently reuse an older release. Credentials stay out of exported files and the frontend. Paths and MapIllustrations are separate QGIS exports and are not part of this three-table reader.

The running map uses the reviewed bundle in `backend/app/data/campus/`. These inventory commands prepare a candidate; they do not control a map session or automatically replace that bundle. A refresh must deliberately review the candidate inventory, corresponding QGIS geometries, hashes and provenance together. Keep generated doorway links null unless explicitly assigned. MapIllustrations must remain excluded from routing.

The bundled inventory was fetched October 28, 2026 at 21:46:03.554 UTC. A connected read on October 29 at 19:25 UTC confirmed the same entrance facts, relationships and saved path/illustration geometries. A new blank Buildings row (`recyrrWfFN44KOKB0`) prevents a fresh complete inventory from passing validation. The last validated release is retained explicitly; the row was not deleted or silently omitted. See the bundle's `manifest.json` for the diagnostic comparison and file hashes.
