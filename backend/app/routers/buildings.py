from fastapi import APIRouter, HTTPException

from app.data.buildings import BUILDING_ENTRANCES, BUILDINGS, find_building
from app.schemas.building import Building, BuildingEntrance

router = APIRouter(prefix="/buildings", tags=["buildings"])


@router.get("", response_model=list[Building])
def list_buildings():
    return BUILDINGS


@router.get("/{building_id}", response_model=Building)
def get_building(building_id: int):
    building = find_building(building_id)
    if building is None:
        raise HTTPException(status_code=404, detail="Building not found")
    return building


@router.get("/{building_id}/entrances", response_model=list[BuildingEntrance])
def list_building_entrances(building_id: int):
    if find_building(building_id) is None:
        raise HTTPException(status_code=404, detail="Building not found")
    return [e for e in BUILDING_ENTRANCES if building_id in e.building_ids]
