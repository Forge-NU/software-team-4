from collections.abc import Generator
from typing import Annotated

import httpx
from fastapi import Depends, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.schemas.auth import AuthenticatedUser, UserProfile


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    supabase_url: str | None = None
    supabase_anon_key: str | None = None
    supabase_publishable_key: str | None = None
    # The reset email opens this URL. It has to be listed in the Supabase
    # dashboard under Authentication → URL Configuration → Redirect URLs.
    password_reset_redirect_url: str = "frontend://reset-password"

    @property
    def api_key(self) -> str | None:
        return self.supabase_anon_key or self.supabase_publishable_key


class SupabaseAuthClient:
    def __init__(
        self,
        url: str,
        api_key: str,
        transport: httpx.BaseTransport | None = None,
        redirect_url: str | None = None,
    ) -> None:
        self._redirect_url = redirect_url
        self._client = httpx.Client(
            base_url=f"{url.rstrip('/')}/auth/v1/",
            headers={"apikey": api_key},
            timeout=10.0,
            transport=transport,
        )

    def close(self) -> None:
        self._client.close()

    def register(self, email: str, password: str) -> dict[str, object]:
        return self._request("POST", "signup", json={"email": email, "password": password})

    def login(self, email: str, password: str) -> dict[str, object]:
        return self._request(
            "POST",
            "token",
            params={"grant_type": "password"},
            json={"email": email, "password": password},
        )

    def guest_sign_in(self) -> dict[str, object]:
        return self._request("POST", "signup", json={})

    def recover(self, email: str) -> None:
        params = {"redirect_to": self._redirect_url} if self._redirect_url else None
        self._request("POST", "recover", params=params, json={"email": email})

    def update_password(self, access_token: str, password: str) -> UserProfile:
        data = self._request(
            "PUT",
            "user",
            access_token=access_token,
            json={"password": password},
        )
        return UserProfile.model_validate(data)

    def logout(self, access_token: str) -> None:
        self._request("POST", "logout", access_token=access_token)

    def get_user(self, access_token: str) -> UserProfile:
        data = self._request("GET", "user", access_token=access_token)
        return UserProfile.model_validate(data)

    def update_user(
        self,
        access_token: str,
        user_metadata: dict[str, object],
    ) -> UserProfile:
        data = self._request(
            "PUT",
            "user",
            access_token=access_token,
            json={"data": user_metadata},
        )
        return UserProfile.model_validate(data)

    def _request(
        self,
        method: str,
        path: str,
        *,
        access_token: str | None = None,
        params: dict[str, str] | None = None,
        json: dict[str, object] | None = None,
    ) -> dict[str, object]:
        headers = (
            {"Authorization": f"Bearer {access_token}"}
            if access_token is not None
            else None
        )
        try:
            response = self._client.request(
                method,
                path,
                params=params,
                json=json,
                headers=headers,
            )
        except httpx.RequestError as error:
            raise HTTPException(
                status_code=503,
                detail="Supabase Auth is unavailable",
            ) from error

        if response.is_error:
            try:
                body = response.json()
            except ValueError:
                body = {}
            detail = body.get("msg") or body.get("message") or "Supabase Auth request failed"
            status_code = response.status_code
            if status_code >= 500:
                status_code = 502
            raise HTTPException(status_code=status_code, detail=str(detail))

        if not response.content:
            return {}
        try:
            body = response.json()
        except ValueError as error:
            raise HTTPException(
                status_code=502,
                detail="Supabase Auth returned an invalid response",
            ) from error
        if not isinstance(body, dict):
            raise HTTPException(
                status_code=502,
                detail="Supabase Auth returned an invalid response",
            )
        return body


def get_settings() -> Settings:
    return Settings()


def get_supabase_auth() -> Generator[SupabaseAuthClient, None, None]:
    settings = get_settings()
    if not settings.supabase_url or not settings.api_key:
        raise HTTPException(
            status_code=503,
            detail="Supabase Auth is not configured",
        )

    client = SupabaseAuthClient(
        settings.supabase_url,
        settings.api_key,
        redirect_url=settings.password_reset_redirect_url,
    )
    try:
        yield client
    finally:
        client.close()


bearer_scheme = HTTPBearer(auto_error=False)


def require_bearer_token(
    credentials: Annotated[
        HTTPAuthorizationCredentials | None,
        Depends(bearer_scheme),
    ],
) -> HTTPAuthorizationCredentials:
    if credentials is None:
        raise HTTPException(
            status_code=401,
            detail="Bearer token required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return credentials


def get_current_user(
    credentials: Annotated[
        HTTPAuthorizationCredentials,
        Depends(require_bearer_token),
    ],
    auth_client: Annotated[SupabaseAuthClient, Depends(get_supabase_auth)],
) -> AuthenticatedUser:
    try:
        profile = auth_client.get_user(credentials.credentials)
    except HTTPException as error:
        if error.status_code in {400, 401, 403}:
            raise HTTPException(
                status_code=401,
                detail="Invalid or expired bearer token",
                headers={"WWW-Authenticate": "Bearer"},
            ) from error
        raise

    return AuthenticatedUser(
        access_token=credentials.credentials,
        profile=profile,
    )
