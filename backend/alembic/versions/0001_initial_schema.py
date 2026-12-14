"""Initial PostGIS schema for RandoAtlas.

Revision ID: 0001_initial_schema
Revises:
Create Date: 2026-12-14
"""

from collections.abc import Sequence

import geoalchemy2
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

from alembic import op

revision: str = "0001_initial_schema"
down_revision: str | Sequence[str] | None = None
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS postgis;")

    op.create_table(
        "routes",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("external_id", sa.Text(), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("massif", sa.Text(), nullable=True),
        sa.Column("region", sa.Text(), nullable=True),
        sa.Column("country", sa.Text(), nullable=True),
        sa.Column(
            "start_point",
            geoalchemy2.Geography(geometry_type="POINT", srid=4326, spatial_index=False),
            nullable=False,
        ),
        sa.Column(
            "summit_point",
            geoalchemy2.Geography(geometry_type="POINT", srid=4326, spatial_index=False),
            nullable=True,
        ),
        sa.Column(
            "track_geom",
            geoalchemy2.Geometry(geometry_type="MULTILINESTRING", srid=4326, spatial_index=False),
            nullable=True,
        ),
        sa.Column("elevation_profile", postgresql.JSONB(astext_type=sa.Text()), nullable=True),
        sa.Column("elevation_gain_m", sa.Integer(), nullable=True),
        sa.Column("elevation_loss_m", sa.Integer(), nullable=True),
        sa.Column("elevation_min_m", sa.Integer(), nullable=True),
        sa.Column("elevation_max_m", sa.Integer(), nullable=True),
        sa.Column("distance_km", sa.Double(), nullable=True),
        sa.Column("duration_hours", sa.Double(), nullable=True),
        sa.Column("ski_rating", sa.Text(), nullable=True),
        sa.Column("ski_rating_rank", sa.Double(), nullable=True),
        sa.Column("global_rating", sa.Text(), nullable=True),
        sa.Column("exposure", sa.Text(), nullable=True),
        sa.Column(
            "orientations",
            postgresql.ARRAY(sa.Text()),
            nullable=False,
            server_default="{}",
        ),
        sa.Column("max_slope_deg", sa.Integer(), nullable=True),
        sa.Column("summary", sa.Text(), nullable=True),
        sa.Column("itinerary", sa.Text(), nullable=True),
        sa.Column("access_notes", sa.Text(), nullable=True),
        sa.Column("source_url", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "updated_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column(
            "synced_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.UniqueConstraint("source", "external_id", name="uq_routes_source_external_id"),
    )

    op.create_index("ix_routes_source", "routes", ["source"])
    op.create_index("ix_routes_ski_rating_rank", "routes", ["ski_rating_rank"])
    op.create_index("ix_routes_exposure", "routes", ["exposure"])
    op.create_index("ix_routes_start_point", "routes", ["start_point"], postgresql_using="gist")
    op.create_index("ix_routes_track_geom", "routes", ["track_geom"], postgresql_using="gist")
    op.create_index("ix_routes_orientations", "routes", ["orientations"], postgresql_using="gin")

    op.create_table(
        "route_outings",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column(
            "route_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("routes.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("external_id", sa.Text(), nullable=False, unique=True),
        sa.Column("outing_date", sa.Date(), nullable=True),
        sa.Column("title", sa.Text(), nullable=True),
        sa.Column("snow_quality", sa.Text(), nullable=True),
        sa.Column("condition_rating", sa.Text(), nullable=True),
        sa.Column(
            "track_geom",
            geoalchemy2.Geometry(geometry_type="MULTILINESTRING", srid=4326, spatial_index=False),
            nullable=True,
        ),
        sa.Column("source_url", sa.Text(), nullable=True),
        sa.Column(
            "synced_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
    )
    op.create_index("ix_route_outings_route_id", "route_outings", ["route_id"])

    op.create_table(
        "sync_runs",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True, nullable=False),
        sa.Column("source", sa.Text(), nullable=False),
        sa.Column("status", sa.Text(), nullable=False),
        sa.Column("routes_upserted", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("outings_upserted", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("error_message", sa.Text(), nullable=True),
        sa.Column(
            "started_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade() -> None:
    op.drop_table("sync_runs")
    op.drop_index("ix_route_outings_route_id", table_name="route_outings")
    op.drop_table("route_outings")
    op.drop_index("ix_routes_orientations", table_name="routes")
    op.drop_index("ix_routes_track_geom", table_name="routes")
    op.drop_index("ix_routes_start_point", table_name="routes")
    op.drop_index("ix_routes_exposure", table_name="routes")
    op.drop_index("ix_routes_ski_rating_rank", table_name="routes")
    op.drop_index("ix_routes_source", table_name="routes")
    op.drop_table("routes")
