from fastapi import FastAPI, HTTPException

from app.data.buildings import BUILDING_ENTRANCES, BUILDINGS, find_building
from app.schemas.building import Building, BuildingEntrance

app = FastAPI(title="Campus Nav API")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.get("/buildings", response_model=list[Building], tags=["buildings"])
def list_buildings():
    return BUILDINGS


@app.get("/buildings/{building_id}", response_model=Building, tags=["buildings"])
def get_building(building_id: int):
    building = find_building(building_id)
    if building is None:
        raise HTTPException(status_code=404, detail="Building not found")
    return building


@app.get(
    "/buildings/{building_id}/entrances",
    response_model=list[BuildingEntrance],
    tags=["buildings"],
)
def list_building_entrances(building_id: int):
    if find_building(building_id) is None:
        raise HTTPException(status_code=404, detail="Building not found")
    return [e for e in BUILDING_ENTRANCES if e.building_id == building_id]
