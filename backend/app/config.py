"""Settings from the environment.

Every value is required: production values come from deploy configuration, never from code,
and a missing value stops the application at startup (fail closed).
"""

import re
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

# An origin is scheme + host (+ port) only: no path, no trailing slash, no wildcard.
_ORIGIN = re.compile(r"https?://[A-Za-z0-9.\-]+(:[0-9]{1,5})?")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    allowed_origins: Annotated[list[str], NoDecode]
    max_body_bytes: Annotated[int, Field(gt=0)]
    max_text_chars: Annotated[int, Field(gt=0)]
    max_pages: Annotated[int, Field(gt=0)]
    rate_limit_per_minute: Annotated[int, Field(gt=0)]
    # Gemini on Google Cloud (Vertex AI). Auth is by Application Default Credentials only.
    google_cloud_project: Annotated[str, Field(pattern=r"^[a-z][a-z0-9\-]{4,28}[a-z0-9]$")]
    google_cloud_location: Annotated[str, Field(pattern=r"^[a-z0-9\-]{2,30}$")]
    gemini_model: Annotated[str, Field(pattern=r"^gemini-[a-z0-9.\-]+$")]

    @field_validator("allowed_origins", mode="before")
    @classmethod
    def split_origins(cls, value: object) -> object:
        if isinstance(value, str):
            return [part.strip() for part in value.split(",") if part.strip()]
        return value

    @field_validator("allowed_origins")
    @classmethod
    def check_origins(cls, origins: list[str]) -> list[str]:
        if not origins:
            raise ValueError("ALLOWED_ORIGINS must list at least one origin")
        for origin in origins:
            if _ORIGIN.fullmatch(origin) is None:
                raise ValueError(
                    "Each allowed origin must be scheme://host[:port] without a path or wildcard"
                )
        return origins
