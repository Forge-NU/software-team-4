from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException

from app.auth import SupabaseAuthClient, get_current_user, get_supabase_auth
from app.schemas.auth import (
    AuthenticatedUser,
    AuthSession,
    Credentials,
    EmailAddress,
    PasswordChange,
    StatusMessage,
    UserProfile,
)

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


RESET_SENT = "Check your email for a link to reset your password."


@router.post("/forgot-password", response_model=StatusMessage)
def forgot_password(
    body: EmailAddress,
    auth_client: Annotated[SupabaseAuthClient, Depends(get_supabase_auth)],
) -> dict[str, str]:
    try:
        auth_client.recover(str(body.email))
    except HTTPException as error:
        # The same reply either way, so an address cannot be checked for an account.
        if error.status_code in {400, 404}:
            return {"message": RESET_SENT}
        raise
    return {"message": RESET_SENT}


@router.post("/reset-password", response_model=UserProfile)
def reset_password(
    body: PasswordChange,
    current_user: Annotated[AuthenticatedUser, Depends(get_current_user)],
    auth_client: Annotated[SupabaseAuthClient, Depends(get_supabase_auth)],
) -> UserProfile:
    return auth_client.update_password(current_user.access_token, body.password)


@router.post("/guest", response_model=AuthSession)
def guest_sign_in(
    auth_client: Annotated[SupabaseAuthClient, Depends(get_supabase_auth)],
) -> dict[str, object]:
    return auth_client.guest_sign_in()
