from sqlalchemy import delete, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.db.models import Product, ProductReview, ReviewStatus, User
from app.utils.redis import cache_delete_pattern


async def _invalidate(db: AsyncSession, product_ids: set[int]) -> None:
    if not product_ids:
        return
    await cache_delete_pattern("products:*")
    slugs = (await db.execute(select(Product.slug).where(Product.id.in_(product_ids)))).scalars().all()
    for slug in slugs:
        await cache_delete_pattern(f"product:{slug}")


async def list_reviews(
    db: AsyncSession,
    *,
    status: ReviewStatus | None = None,
    search: str | None = None,
    page: int = 1,
    limit: int = 20,
) -> tuple[list[ProductReview], int, dict]:
    q = (
        select(ProductReview)
        .join(Product, ProductReview.product_id == Product.id)
        .outerjoin(User, ProductReview.user_id == User.id)
        .options(selectinload(ProductReview.product), selectinload(ProductReview.user))
    )
    if status:
        q = q.where(ProductReview.status == status)
    if search and search.strip():
        pattern = f"%{search.strip()}%"
        q = q.where(or_(
            Product.name.ilike(pattern),
            ProductReview.title.ilike(pattern),
            ProductReview.body.ilike(pattern),
            ProductReview.guest_name.ilike(pattern),
            User.full_name.ilike(pattern),
            User.email.ilike(pattern),
        ))
    total = (await db.execute(select(func.count()).select_from(q.subquery()))).scalar() or 0
    items = (
        await db.execute(q.order_by(ProductReview.created_at.desc()).offset((page - 1) * limit).limit(limit))
    ).scalars().all()
    counts = {s.value: 0 for s in ReviewStatus}
    for s, n in (await db.execute(select(ProductReview.status, func.count()).group_by(ProductReview.status))).all():
        counts[s.value] = n
    return list(items), total, counts


async def set_status(db: AsyncSession, review_ids: list[int], status: ReviewStatus) -> int:
    reviews = (await db.execute(select(ProductReview).where(ProductReview.id.in_(review_ids)))).scalars().all()
    for review in reviews:
        review.status = status
    await db.flush()
    await _invalidate(db, {r.product_id for r in reviews})
    return len(reviews)


async def delete_reviews(db: AsyncSession, review_ids: list[int]) -> int:
    product_ids = set(
        (await db.execute(select(ProductReview.product_id).where(ProductReview.id.in_(review_ids)))).scalars().all()
    )
    result = await db.execute(delete(ProductReview).where(ProductReview.id.in_(review_ids)))
    await db.flush()
    await _invalidate(db, product_ids)
    return result.rowcount or 0


def to_admin_review(review: ProductReview) -> dict:
    return {
        "id": review.id,
        "product_id": review.product_id,
        "product_name": review.product.name if review.product else "",
        "product_slug": review.product.slug if review.product else "",
        "user_id": review.user_id,
        "author_name": review.user.full_name if review.user else (review.guest_name or "Guest customer"),
        "author_email": review.user.email if review.user else None,
        "rating": review.rating,
        "title": review.title,
        "body": review.body,
        "status": review.status.value,
        "is_verified_purchase": review.is_verified_purchase,
        "reported_count": review.reported_count,
        "created_at": review.created_at,
    }
