"""Admin MFA, recovery codes, and authentication challenge models (T-13)."""

from datetime import datetime
from uuid import UUID

from sqlalchemy import BigInteger, CheckConstraint, DateTime, ForeignKey, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class AdminMfa(Base):
    __tablename__ = "admin_mfa"
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), unique=True)
    encrypted_totp_secret: Mapped[str | None] = mapped_column(Text)
    pending_token_hash: Mapped[str | None] = mapped_column(Text)
    pending_encrypted_totp_secret: Mapped[str | None] = mapped_column(Text)
    enabled_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    last_used_step: Mapped[int | None] = mapped_column(BigInteger)


class AdminRecoveryCode(Base):
    __tablename__ = "admin_recovery_codes"
    __table_args__ = (
        CheckConstraint("code_hash ~ '^[0-9a-f]{64}$'", name="code_hash"),
        UniqueConstraint("user_id", "code_hash", name="uq_admin_recovery_codes_user_hash"),
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    code_hash: Mapped[str] = mapped_column(Text)
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class AdminMfaChallenge(Base):
    __tablename__ = "admin_mfa_challenges"
    __table_args__ = (
        CheckConstraint("token_hash ~ '^[0-9a-f]{64}$'", name="token_hash"),
        CheckConstraint("purpose IN ('login', 'enroll')", name="purpose"),
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(Text, unique=True)
    purpose: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)
    consumed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
