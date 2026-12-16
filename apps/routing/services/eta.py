"""DST-safe distance-proportional checkpoint ETA calculation service."""

from __future__ import annotations

import math
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone as dt_timezone

from apps.core.exceptions import InvalidRoutingInputError
from apps.routing.services.checkpoints import RouteCheckpoint

ETA_METHOD = "distance_proportional_estimate"
ETA_DISCLAIMER = (
    "Distance-based duration interpolation estimate; does not model live traffic, "
    "road-class speed limits, or driver rest breaks."
)


@dataclass(frozen=True, slots=True)
class CheckpointWithETA:
    checkpoint: RouteCheckpoint
    estimated_elapsed_minutes: float
    estimated_arrival_time: datetime
    estimated_arrival_utc: datetime

    @property
    def sequence_number(self) -> int:
        return self.checkpoint.sequence_number


def compute_checkpoints_with_etas(
    checkpoints: tuple[RouteCheckpoint, ...] | list[RouteCheckpoint],
    *,
    departure_time: datetime,
    total_duration_minutes: float,
    total_distance_miles: float,
) -> tuple[CheckpointWithETA, ...]:
    """
    Calculate timezone-aware checkpoint ETAs using UTC elapsed-time arithmetic
    converted back to the departure timezone (preserving DST transitions cleanly).
    """
    if not isinstance(departure_time, datetime) or departure_time.tzinfo is None or departure_time.utcoffset() is None:
        raise InvalidRoutingInputError("departure_time must be a timezone-aware datetime.")
    if not math.isfinite(total_duration_minutes) or total_duration_minutes < 0.0:
        raise InvalidRoutingInputError("total_duration_minutes must be a finite non-negative number.")
    if not math.isfinite(total_distance_miles) or total_distance_miles <= 0.0:
        raise InvalidRoutingInputError("total_distance_miles must be finite and greater than 0.")
    if not checkpoints:
        raise InvalidRoutingInputError("checkpoints cannot be empty.")

    departure_utc = departure_time.astimezone(dt_timezone.utc)
    local_tz = departure_time.tzinfo

    results: list[CheckpointWithETA] = []
    for cp in checkpoints:
        fraction = max(0.0, min(1.0, cp.cumulative_distance_miles / total_distance_miles))
        elapsed_min = fraction * float(total_duration_minutes)
        eta_utc = departure_utc + timedelta(minutes=elapsed_min)
        eta_local = eta_utc.astimezone(local_tz)
        results.append(
            CheckpointWithETA(
                checkpoint=cp,
                estimated_elapsed_minutes=round(elapsed_min, 2),
                estimated_arrival_time=eta_local,
                estimated_arrival_utc=eta_utc,
            )
        )
    return tuple(results)
