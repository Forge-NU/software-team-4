"""Create the empty Hayden/Snell editing layers using the QGIS Python runtime."""

import argparse
from pathlib import Path

from qgis.core import (
    QgsApplication,
    QgsLineSymbol,
    QgsMarkerSymbol,
    QgsProject,
    QgsVectorFileWriter,
    QgsVectorLayer,
)

LAYERS = (
    (
        "tunnel_portals",
        "Point",
        ("portal_id", "building_id", "exterior_id", "label"),
        "#0e7490",
        "circle",
    ),
    (
        "tunnel_paths",
        "LineString",
        ("path_id", "from_portal", "to_portal"),
        "#0e7490",
        "dash",
    ),
    ("indoor_connectors", "LineString", ("portal_id",), "#a65d00", "dot"),
    ("tunnel_approaches", "LineString", ("portal_id", "walk_id"), "#3473ba", "solid"),
)


def create_layers(output):
    if output.exists():
        raise FileExistsError(f"{output} already exists. Open it to continue editing.")
    for index, (name, geometry, fields, color, pattern) in enumerate(LAYERS):
        uri = f"{geometry}?crs=epsg:26986" + "".join(
            f"&field={field}:string" for field in fields
        )
        memory = QgsVectorLayer(uri, name, "memory")
        options = QgsVectorFileWriter.SaveVectorOptions()
        options.layerName = name
        options.driverName = "GPKG"
        if index:
            options.actionOnExistingFile = QgsVectorFileWriter.CreateOrOverwriteLayer
        error, message, *_ = QgsVectorFileWriter.writeAsVectorFormatV3(
            memory,
            str(output),
            QgsProject.instance().transformContext(),
            options,
        )
        if error != QgsVectorFileWriter.NoError:
            raise RuntimeError(message)

        layer = QgsVectorLayer(f"{output}|layername={name}", name, "ogr")
        if geometry == "Point":
            symbol = QgsMarkerSymbol.createSimple(
                {
                    "name": pattern,
                    "color": color,
                    "outline_color": "#ffffff",
                    "size": "3.5",
                }
            )
        else:
            symbol = QgsLineSymbol.createSimple(
                {
                    "line_color": color,
                    "line_style": pattern,
                    "line_width": "0.8",
                }
            )
        layer.renderer().setSymbol(symbol)
        layer.saveStyleToDatabase(name, "Hayden–Snell pilot routing", True, "")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "qgis_project",
        type=Path,
        help="Folder containing the QGIS project and data/review",
    )
    args = parser.parse_args()
    output = args.qgis_project / "data" / "review" / "hayden-snell-tunnel.gpkg"
    app = QgsApplication([], False)
    app.initQgis()
    create_layers(output)
    print(output)


if __name__ == "__main__":
    main()
