from fastapi import APIRouter, Depends, HTTPException, Path
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import CheckoutUser, get_checkout_user, get_current_active_user
from app.db.models import User
from app.db.session import get_db
from app.schemas.address import AddressCreate, AddressResponse, AddressUpdate, PincodeLookupResponse
from app.services import address_service, delivery_area_service, pincode_service, settings_service

router = APIRouter(prefix="/addresses", tags=["addresses"])


@router.get("/pincode/{pincode}", response_model=PincodeLookupResponse)
async def lookup_pincode(
    pincode: str = Path(pattern=r"^[1-9]\d{5}$"),
    db: AsyncSession = Depends(get_db),
):
    result = dict(await pincode_service.lookup(pincode))
    store = await settings_service.get_or_create_settings(db)
    result["serviceable"] = (
        delivery_area_service.blocked_region(result.get("state"), pincode, store.blocked_states) is None
    )
    return result


@router.get("", response_model=list[AddressResponse])
async def list_addresses(
    checkout_user: CheckoutUser = Depends(get_checkout_user),
    db: AsyncSession = Depends(get_db),
):
    addresses = await address_service.list_addresses(db, checkout_user.user.id)
    if checkout_user.is_guest:
        addresses = [a for a in addresses if a.id > checkout_user.address_floor]
    return addresses


@router.post("", response_model=AddressResponse, status_code=201)
async def create_address(
    body: AddressCreate,
    checkout_user: CheckoutUser = Depends(get_checkout_user),
    db: AsyncSession = Depends(get_db),
):
    if checkout_user.is_guest:
        body = body.model_copy(update={"is_default": False})
    return await address_service.create_address(db, checkout_user.user.id, body)


@router.put("/{address_id}", response_model=AddressResponse)
async def update_address(
    address_id: int,
    body: AddressUpdate,
    user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    addr = await address_service.update_address(db, address_id, user.id, body)
    if not addr:
        raise HTTPException(status_code=404, detail="Address not found")
    return addr


@router.delete("/{address_id}", status_code=204)
async def delete_address(
    address_id: int,
    user: User = Depends(get_current_active_user),
    db: AsyncSession = Depends(get_db),
):
    deleted = await address_service.delete_address(db, address_id, user.id)
    if not deleted:
        raise HTTPException(status_code=404, detail="Address not found")
