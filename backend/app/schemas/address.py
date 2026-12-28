from typing import Literal

from pydantic import BaseModel, Field

AddressType = Literal["home", "work", "other"]


class AddressCreate(BaseModel):
    full_name: str = Field(min_length=1, max_length=255)
    phone: str = Field(min_length=7, max_length=20)
    line1: str = Field(min_length=1, max_length=500)
    line2: str | None = Field(default=None, max_length=500)
    landmark: str | None = Field(default=None, max_length=255)
    city: str = Field(min_length=1, max_length=100)
    state: str = Field(min_length=1, max_length=100)
    pincode: str = Field(pattern=r"^\d{6}$")
    alt_phone: str | None = Field(default=None, max_length=20)
    address_type: AddressType | None = None
    is_default: bool = False


class AddressUpdate(BaseModel):
    full_name: str | None = None
    phone: str | None = None
    line1: str | None = None
    line2: str | None = None
    landmark: str | None = Field(default=None, max_length=255)
    city: str | None = None
    state: str | None = None
    pincode: str | None = Field(default=None, pattern=r"^\d{6}$")
    alt_phone: str | None = Field(default=None, max_length=20)
    address_type: AddressType | None = None
    is_default: bool | None = None


class AddressResponse(BaseModel):
    id: int
    user_id: int
    full_name: str
    phone: str
    line1: str
    line2: str | None
    landmark: str | None = None
    city: str
    state: str
    pincode: str
    alt_phone: str | None = None
    address_type: str | None = None
    is_default: bool

    model_config = {"from_attributes": True}


class PincodeLookupResponse(BaseModel):
    pincode: str
    checked: bool = True
    found: bool
    serviceable: bool = True
    city: str | None = None
    state: str | None = None
    district: str | None = None
    areas: list[str] = []
