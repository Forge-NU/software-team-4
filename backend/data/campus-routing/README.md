# Boston campus routing snapshot

This snapshot carries the reviewed building and exterior entrance inventory, public walking geometry and stair evidence. The walking geometry includes OpenStreetMap data © OpenStreetMap contributors, available under the [Open Database License](https://www.openstreetmap.org/copyright). The evidence JSON lists university and public sources. Google Maps links corroborate two routes.

Load into a dedicated pilot database using the repository's routing dependencies and a configured `FORGE_ROUTING_DSN`.

```sh
python scripts/campus_route.py load backend/data/campus-routing --expanded
```

For a dry run of the building and entrance import, configure `FORGE_SHARED_POSTGRES_DSN` against the intended application database with its migrations applied. The importer rolls back unless `--apply` is passed.

```sh
python scripts/import_campus_inventory.py backend/data/campus-routing/extension/ready
```
