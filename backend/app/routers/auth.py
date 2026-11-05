from typing import Annotated

from fastapi import APIRouter, Depends

from app.auth import SupabaseAuthClient, get_current_user, get_supabase_auth
from app.schemas.auth import AuthenticatedUser, AuthSession, Credentials

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/register", response_model=AuthSession)
def register(
    credentials: Credentials,
    auth_client: Annotated[SupabaseAuthClient, Depends(get_supabase_auth)],
) -> dict[str, object]:
    return auth_client.register(
        str(credentials.email),
        credentials.password,
    )


@router.post("/login", response_model=AuthSession)
def login(
    credentials: Credentials,
    auth_client: Annotated[SupabaseAuthClient, Depends(get_supabase_auth)],
) -> dict[str, object]:
    return auth_client.login(
        str(credentials.email),
        credentials.password,
    )


@router.post("/logout")
def logout(
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    auth_client: Annotated[SupabaseAuthClient, Depends(get_supabase_auth)],
) -> dict[str, str]:
    auth_client.logout(current_user.access_token)
    return {"message": "Logged out"}


@router.post("/guest", response_model=AuthSession)
def guest_sign_in(
    auth_client: Annotated[SupabaseAuthClient, Depends(get_supabase_auth)],
) -> dict[str, object]:
    return auth_client.guest_sign_in()
