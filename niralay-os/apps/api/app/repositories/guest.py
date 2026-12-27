"""
Guest Repository.
"""
from typing import Optional, Sequence
from sqlalchemy import select, or_, func
from sqlalchemy.orm import Session
from app.models.guest import Guest
from app.repositories.base import BaseRepository

class GuestRepository(BaseRepository[Guest]):
    def __init__(self, db: Session):
        super().__init__(Guest, db)

    def search(self, query: Optional[str] = None, skip: int = 0, limit: int = 20) -> tuple[Sequence[Guest], int]:
        stmt = select(self.model)
        
        if query:
            stmt = stmt.where(
                or_(
                    self.model.full_name.ilike(f"%{query}%"),
                    self.model.email.ilike(f"%{query}%"),
                    self.model.phone.ilike(f"%{query}%"),
                    self.model.id_number.ilike(f"%{query}%")
                )
            )
            
        total = self.db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
        
        stmt = stmt.offset(skip).limit(limit)
        items = self.db.scalars(stmt).all()
        return items, total

    def find_by_email(self, email: str) -> Optional[Guest]:
        """
        Return the most-recently-created active guest matching this email address.

        Used by the public booking flow to deduplicate guests:
        if a guest books again with the same email, we reuse their existing
        profile rather than creating a duplicate.
        """
        if not email:
            return None
        return (
            self.db.query(Guest)
            .filter(
                Guest.email == email.lower().strip(),
                Guest.is_active.is_(True),
            )
            .order_by(Guest.created_at.desc())
            .first()
        )
