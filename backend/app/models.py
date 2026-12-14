import uuid
from datetime import date, datetime
from typing import Any

from geoalchemy2 import Geography, Geometry
from sqlalchemy import (
    Date,
    DateTime,
    Double,
    ForeignKey,
    Index,
    Integer,
    Text,
    UniqueConstraint,
    func,
)
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    """Base SQLAlchemy ORM declarative class."""


class Route(Base):
    """Ski touring route cached in Neon PostGIS."""

    __tablename__ = "routes"
    __table_args__ = (
        UniqueConstraint("source", "external_id", name="uq_routes_source_external_id"),
        Index("ix_routes_start_point", "start_point", postgresql_using="gist"),
        Index("ix_routes_track_geom", "track_geom", postgresql_using="gist"),
        Index("ix_routes_orientations", "orientations", postgresql_using="gin"),
    )

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    source: Mapped[str] = mapped_column(Text, nullable=False, index=True)
    external_id: Mapped[str] = mapped_column(Text, nullable=False)
    title: Mapped[str] = mapped_column(Text, nullable=False)
    massif: Mapped[str | None] = mapped_column(Text, nullable=True)
    region: Mapped[str | None] = mapped_column(Text, nullable=True)
    country: Mapped[str | None] = mapped_column(Text, nullable=True)

    start_point: Mapped[Any] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=False,
    )
    summit_point: Mapped[Any | None] = mapped_column(
        Geography(geometry_type="POINT", srid=4326, spatial_index=False),
        nullable=True,
    )
    track_geom: Mapped[Any | None] = mapped_column(
        Geometry(geometry_type="MULTILINESTRING", srid=4326, spatial_index=False),
        nullable=True,
    )

    elevation_profile: Mapped[list[dict[str, float]] | None] = mapped_column(JSONB, nullable=True)
    elevation_gain_m: Mapped[int | None] = mapped_column(Integer, nullable=True)
    elevation_loss_m: Mapped[int | None] = mapped_column(Integer, nullable=True)
    elevation_min_m: Mapped[int | None] = mapped_column(Integer, nullable=True)
    elevation_max_m: Mapped[int | None] = mapped_column(Integer, nullable=True)
    distance_km: Mapped[float | None] = mapped_column(Double, nullable=True)
    duration_hours: Mapped[float | None] = mapped_column(Double, nullable=True)

    ski_rating: Mapped[str | None] = mapped_column(Text, nullable=True)
    ski_rating_rank: Mapped[float | None] = mapped_column(Double, nullable=True, index=True)
    global_rating: Mapped[str | None] = mapped_column(Text, nullable=True)
    exposure: Mapped[str | None] = mapped_column(Text, nullable=True, index=True)
    orientations: Mapped[list[str]] = mapped_column(
        ARRAY(Text),
        nullable=False,
        default=list,
        server_default="{}",
    )
    max_slope_deg: Mapped[int | None] = mapped_column(Integer, nullable=True)

    summary: Mapped[str | None] = mapped_column(Text, nullable=True)
    itinerary: Mapped[str | None] = mapped_column(Text, nullable=True)
    access_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        onupdate=func.now(),
    )
    synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    outings: Mapped[list["RouteOuting"]] = relationship(
        back_populates="route",
        cascade="all, delete-orphan",
        order_by="desc(RouteOuting.outing_date)",
    )


class RouteOuting(Base):
    """Recent ski touring outing / trip report and optional GPS track."""

    __tablename__ = "route_outings"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    route_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("routes.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    external_id: Mapped[str] = mapped_column(Text, nullable=False, unique=True)
    outing_date: Mapped[date | None] = mapped_column(Date, nullable=True)
    title: Mapped[str | None] = mapped_column(Text, nullable=True)
    snow_quality: Mapped[str | None] = mapped_column(Text, nullable=True)
    condition_rating: Mapped[str | None] = mapped_column(Text, nullable=True)
    track_geom: Mapped[Any | None] = mapped_column(
        Geometry(geometry_type="MULTILINESTRING", srid=4326, spatial_index=False),
        nullable=True,
    )
    source_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    synced_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )

    route: Mapped[Route] = relationship(back_populates="outings")


class SyncRun(Base):
    """Audit log for server-side route synchronization runs."""

    __tablename__ = "sync_runs"

    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uuid.uuid4)
    source: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(Text, nullable=False)
    routes_upserted: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    outings_upserted: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
    )
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
