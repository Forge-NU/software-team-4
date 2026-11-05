from typing import Annotated

from fastapi import APIRouter, Depends

from app.auth import SupabaseAuthClient, get_current_user, get_supabase_auth
from app.schemas.auth import AuthenticatedUser, UserMetadataUpdate, UserProfile

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/me", response_model=UserProfile)
def get_me(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
) -> UserProfile:
    return current_user.profile


@router.patch("/me", response_model=UserProfile)
def patch_me(
    update: UserMetadataUpdate,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    auth_client: Annotated[SupabaseAuthClient, Depends(get_supabase_auth)],
) -> UserProfile:
    return auth_client.update_user(
        current_user.access_token,
        update.user_metadata,
    )
