from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class Credentials(BaseModel):
    email: EmailStr
    password: str = Field(min_length=6)


class EmailAddress(BaseModel):
    email: EmailStr


class PasswordChange(BaseModel):
    password: str = Field(min_length=6)


class StatusMessage(BaseModel):
    message: str


class UserProfile(BaseModel):
    model_config = ConfigDict(extra="ignore")

    id: str
    email: EmailStr | None = None
    is_anonymous: bool = False

    @field_validator("email", mode="before")
    @classmethod
    def blank_email_is_missing(cls, value: object) -> object:
        # Anonymous Supabase users come back with an empty email string.
        if isinstance(value, str) and not value.strip():
            return None
        return value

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
