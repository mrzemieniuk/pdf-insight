"""Request model of POST /api/analyze (see docs/ARCHITECTURE.md, "Kontrakt API")."""

from typing import Annotated, Self

from pydantic import BaseModel, ConfigDict, Field, model_validator

from app.schema import Text255


class _StrictModel(BaseModel):
    model_config = ConfigDict(strict=True, extra="ignore")


class PageText(_StrictModel):
    number: Annotated[int, Field(ge=1)]
    text: str
    # True when the browser recognised the text from an image of the page (OCR). It is optional,
    # so a client that does not know about it keeps working (docs/adr/0013-ocr-w-przegladarce.md).
    ocr: bool = False


class AnalyzeRequest(_StrictModel):
    fileName: Text255  # noqa: N815 - JSON keys are camelCase by contract
    pages: Annotated[list[PageText], Field(min_length=1)]

    @model_validator(mode="after")
    def check_page_numbers(self) -> Self:
        # The frontend sends every page, including empty ones, so numbers run 1..N.
        if [page.number for page in self.pages] != list(range(1, len(self.pages) + 1)):
            raise ValueError("Page numbers must run 1..N in order")
        return self
