from pydantic import BaseModel, ConfigDict, EmailStr, Field


class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)


class UserProfile(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    email: EmailStr | None = None
    is_anonymous: bool = False
    user_metadata: dict[str, object] = Field(default_factory=dict)


class AuthSession(BaseModel):
    access_token: str | None = None
    refresh_token: str | None = None
    expires_in: int | None = None
    token_type: str | None = None
    user: UserProfile | None = None


class UserMetadataUpdate(BaseModel):
    user_metadata: dict[str, object]


class AuthenticatedUser(BaseModel):
    access_token: str
    profile: UserProfile
