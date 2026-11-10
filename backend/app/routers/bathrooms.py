from fastapi import APIRouter, HTTPException

from app.data.bathrooms import BATHROOMS, find_bathroom
from app.schemas.bathroom import Bathroom

router = APIRouter(prefix="/bathrooms", tags=["bathrooms"])


@router.get("", response_model=list[Bathroom])
def list_bathrooms(building_id: int | None = None, floor: int | None = None):
    return [
        b
        for b in BATHROOMS
        if (building_id is None or b.building_id == building_id)
        and (floor is None or b.floor == floor)
    ]


@router.get("/{bathroom_id}", response_model=Bathroom)
def get_bathroom(bathroom_id: int):
    bathroom = find_bathroom(bathroom_id)
    if bathroom is None:
        raise HTTPException(status_code=404, detail="Bathroom not found")
    return bathroom
