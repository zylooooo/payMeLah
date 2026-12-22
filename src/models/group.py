import enum
from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    BigInteger,
    Boolean,
    Column,
    DateTime,
    Enum,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import relationship

from infrastructure import Base


class GroupMemberRole(str, enum.Enum):
    """
    Enumeration of possible roles for a group member.
    """

    MEMBER = "member"
    ADMIN = "admin"
    OWNER = "owner"


class Group(Base):
    """
    Group model representing an expense group, a group of users.
    Users can create groups to organize their expenses and payments.
    """

    __tablename__ = "groups"

    id = Column(Integer, primary_key=True, autoincrement=True, comment="Group ID")
    name = Column(String(255), nullable=False, comment="Group name chosen by the user")
    description = Column(Text, nullable=True, comment="Additional description of the group")
    default_currency = Column(
        String(3),
        nullable=False,
        default="SGD",
        comment="Default currency for the group's expenses",
    )
    telegram_chat_id = Column(
        BigInteger,
        nullable=False,
        comment="Telegram chat ID of the group chat where this expense group is created",
    )
    created_by = Column(
        BigInteger,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
        comment="User who created the group",
    )
    created_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        comment="Group creation timestamp",
    )
    updated_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
        comment="Group last update timestamp",
    )
    simplify_debts = Column(
        Boolean,
        default=True,
        nullable=False,
        comment="Whether to show simplified debts by default for this group",
    )
    is_archived = Column(
        Boolean,
        default=False,
        nullable=False,
        comment="Whether this group has been archived by the owner",
    )
    settle_tolerance = Column(
        Numeric,
        nullable=False,
        default=Decimal("0.005"),
        server_default="0.005",
        comment="Pair debts at or below this count as settled; grows when a currency change scales up old sub-cent residues",
    )

    # Relationships
    members = relationship("GroupMember", back_populates="group", cascade="all, delete-orphan")
    expenses = relationship("Expense", back_populates="group", cascade="all, delete-orphan")
    payments = relationship("Payment", back_populates="group")

    def to_dict(self):
        return {
            "id": self.id,
            "name": self.name,
            "description": self.description,
            "default_currency": self.default_currency,
            "telegram_chat_id": self.telegram_chat_id,
            "created_by": self.created_by,
            "created_at": self.created_at.isoformat(),
            "updated_at": self.updated_at.isoformat(),
            "simplify_debts": self.simplify_debts,
            "is_archived": self.is_archived,
            "settle_tolerance": self.settle_tolerance,
        }


class GroupMember(Base):
    """
    Tracks group memberships and roles of users in a group.
    """

    __tablename__ = "group_members"
    __table_args__ = (
        UniqueConstraint("group_id", "user_id", name="uq_group_members_group_user"),
        # role is stored as the enum NAME, hence upper case
        Index(
            "uq_group_members_one_owner",
            "group_id",
            unique=True,
            postgresql_where=text("role = 'OWNER'"),
        ),
    )

    id = Column(Integer, primary_key=True, autoincrement=True, comment="Group member ID")
    group_id = Column(
        Integer,
        ForeignKey("groups.id", ondelete="CASCADE"),
        nullable=False,
        comment="ID of the group the member belongs to",
    )
    user_id = Column(
        BigInteger,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        comment="ID of the user who is a member of the group",
    )
    role = Column(
        Enum(GroupMemberRole, native_enum=False, length=20),
        nullable=False,
        default=GroupMemberRole.MEMBER,
        comment="Role of the user in the group",
    )
    joined_at = Column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        comment="Timestamp when the user joined the group",
    )

    # Relationships
    group = relationship("Group", back_populates="members")
    user = relationship("User", back_populates="groups")

    def to_dict(self):
        return {
            "id": self.id,
            "group_id": self.group_id,
            "user_id": self.user_id,
            "role": self.role.value if self.role else None,
            "joined_at": self.joined_at.isoformat(),
        }
