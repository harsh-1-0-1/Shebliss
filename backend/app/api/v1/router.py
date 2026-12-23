from fastapi import APIRouter

from app.api.v1 import (
    addresses,
    admin,
    auth,
    banners,
    blog,
    cart,
    categories,
    color_families,
    content,
    corporate_inquiries,
    coupons,
    damage_claims,
    health,
    home_sections,
    newsletter,
    orders,
    payments,
    products,
    reviews,
    seo,
    settings,
    stories,
    testimonials,
)

api_router = APIRouter(prefix="/api/v1")
api_router.include_router(health.router)
api_router.include_router(auth.router)
api_router.include_router(categories.router)
api_router.include_router(color_families.router)
api_router.include_router(products.router)
api_router.include_router(reviews.router)
api_router.include_router(cart.router)
api_router.include_router(addresses.router)
api_router.include_router(orders.router)
api_router.include_router(payments.router)
api_router.include_router(damage_claims.router)
api_router.include_router(corporate_inquiries.router)
api_router.include_router(coupons.public_router)
api_router.include_router(coupons.admin_router)
api_router.include_router(newsletter.router)
api_router.include_router(content.public_router)
api_router.include_router(content.admin_router)
api_router.include_router(admin.router)
api_router.include_router(blog.router)
api_router.include_router(banners.router)
api_router.include_router(home_sections.router)
api_router.include_router(stories.router)
api_router.include_router(testimonials.router)
api_router.include_router(settings.router)
api_router.include_router(seo.router)
