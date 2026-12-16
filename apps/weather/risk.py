"""Exact Spotter weather hazard thresholds, truck-load adjustments, mileage, and route ranking."""

from __future__ import annotations

from dataclasses import dataclass
from enum import IntEnum
from typing import Iterable, Sequence

from apps.routing.providers.base import RouteResult


class RiskLevel(IntEnum):
    LOW = 1
    MODERATE = 2
    HIGH = 3
    SEVERE = 4
    NO_TRAVEL = 5

    @property
    def label(self) -> str:
        return {
            RiskLevel.LOW: "Low",
            RiskLevel.MODERATE: "Moderate",
            RiskLevel.HIGH: "High",
            RiskLevel.SEVERE: "Severe",
            RiskLevel.NO_TRAVEL: "No Travel",
        }[self]


RISK_SCORE_SCALE: dict[str, int] = {
    "Low": int(RiskLevel.LOW),
    "Moderate": int(RiskLevel.MODERATE),
    "High": int(RiskLevel.HIGH),
    "Severe": int(RiskLevel.SEVERE),
    "No Travel": int(RiskLevel.NO_TRAVEL),
}

SEGMENT_MILEAGE_RULE = (
    "Distance-weighted route segments between adjacent checkpoints use the higher risk of "
    "the two bounding checkpoints, partitioned into mutually exclusive risk buckets summing "
    "to total route distance."
)

RANKING_CRITERIA: tuple[str, ...] = (
    "Safe routes strictly before any No Travel route",
    "Fewest Severe miles",
    "Fewest High miles",
    "Lowest average risk score",
    "Shortest travel time",
)


def classify_wind_risk(wind_mph: float) -> RiskLevel:
    if wind_mph >= 55.0:
        return RiskLevel.NO_TRAVEL
    if wind_mph >= 45.0:
        return RiskLevel.SEVERE
    if wind_mph >= 35.0:
        return RiskLevel.HIGH
    if wind_mph >= 25.0:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def classify_rain_risk(rain_in_per_hr: float) -> RiskLevel:
    if rain_in_per_hr > 1.00:
        return RiskLevel.NO_TRAVEL
    if rain_in_per_hr >= 0.50:
        return RiskLevel.SEVERE
    if rain_in_per_hr >= 0.25:
        return RiskLevel.HIGH
    if rain_in_per_hr >= 0.10:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


def classify_snow_risk(snow_in_per_hr: float) -> RiskLevel:
    if snow_in_per_hr > 3.0:
        return RiskLevel.NO_TRAVEL
    if snow_in_per_hr >= 2.0:
        return RiskLevel.SEVERE
    if snow_in_per_hr >= 1.0:
        return RiskLevel.HIGH
    if snow_in_per_hr >= 0.5:
        return RiskLevel.MODERATE
    return RiskLevel.LOW


@dataclass(frozen=True, slots=True)
class CheckpointRiskAssessment:
    wind_risk: RiskLevel
    rain_risk: RiskLevel
    snow_risk: RiskLevel
    base_risk: RiskLevel
    load_adjusted_risk: RiskLevel
    load_adjustment_applied: bool
    no_travel: bool
    no_travel_reasons: tuple[str, ...]
    explanation: str


def assess_checkpoint_risk(
    *,
    wind_mph: float,
    rain_in_per_hr: float,
    snow_in_per_hr: float,
    load_weight_lbs: float,
) -> CheckpointRiskAssessment:
    w_risk = classify_wind_risk(wind_mph)
    r_risk = classify_rain_risk(rain_in_per_hr)
    s_risk = classify_snow_risk(snow_in_per_hr)
    base_risk = max(w_risk, r_risk, s_risk)

    load_adjusted = base_risk
    load_escalated = False
    reasons: list[str] = []

    # Exact Spotter truck-load rules
    if wind_mph >= 55.0:
        load_adjusted = RiskLevel.NO_TRAVEL
        reasons.append(f"Wind {wind_mph:.1f} mph (>= 55 mph) triggers No Travel for all loads.")
    elif wind_mph >= 45.0 and load_weight_lbs > 30000.0:
        load_adjusted = RiskLevel.NO_TRAVEL
        load_escalated = True
        reasons.append(
            f"Wind {wind_mph:.1f} mph (45-54 mph) with truck load {load_weight_lbs:,.0f} lb (> 30,000 lb) triggers No Travel."
        )
    elif wind_mph >= 35.0 and load_weight_lbs > 40000.0:
        if load_adjusted < RiskLevel.SEVERE:
            load_adjusted = RiskLevel.SEVERE
            load_escalated = True

    if r_risk == RiskLevel.NO_TRAVEL:
        reasons.append(f"Rain {rain_in_per_hr:.2f} in/hr (> 1.00 in/hr) triggers No Travel.")
    if s_risk == RiskLevel.NO_TRAVEL:
        reasons.append(f"Snow {snow_in_per_hr:.2f} in/hr (> 3.00 in/hr) triggers No Travel.")

    no_travel = load_adjusted == RiskLevel.NO_TRAVEL

    if no_travel and reasons:
        explanation = " ".join(reasons)
    elif load_escalated:
        explanation = (
            f"Wind {wind_mph:.1f} mph (35-44 mph) with truck load {load_weight_lbs:,.0f} lb "
            "(> 40,000 lb) escalated checkpoint risk to Severe."
        )
    else:
        explanation = (
            f"Overall risk is {load_adjusted.label} "
            f"(Wind: {w_risk.label}, Rain: {r_risk.label}, Snow: {s_risk.label})."
        )

    return CheckpointRiskAssessment(
        wind_risk=w_risk,
        rain_risk=r_risk,
        snow_risk=s_risk,
        base_risk=base_risk,
        load_adjusted_risk=load_adjusted,
        load_adjustment_applied=load_escalated,
        no_travel=no_travel,
        no_travel_reasons=tuple(dict.fromkeys(reasons)),
        explanation=explanation,
    )


@dataclass(frozen=True, slots=True)
class RouteRiskSummary:
    total_distance_miles: float
    low_miles: float
    moderate_miles: float
    high_miles: float
    severe_miles: float
    no_travel_miles: float
    average_risk_score: float
    overall_risk: RiskLevel
    no_travel: bool
    no_travel_reasons: tuple[str, ...]


def summarize_route_risk(
    *,
    total_distance_miles: float,
    segment_distances_and_risks: Sequence[tuple[float, RiskLevel]],
    checkpoint_assessments: Iterable[CheckpointRiskAssessment],
) -> RouteRiskSummary:
    buckets: dict[RiskLevel, float] = {lvl: 0.0 for lvl in RiskLevel}
    weighted_sum = 0.0
    measured_dist = 0.0

    for seg_miles, seg_risk in segment_distances_and_risks:
        if seg_miles <= 0.0:
            continue
        buckets[seg_risk] += seg_miles
        weighted_sum += seg_miles * float(int(seg_risk))
        measured_dist += seg_miles

    assessments = list(checkpoint_assessments)
    peak_cp_risk = max((a.load_adjusted_risk for a in assessments), default=RiskLevel.LOW)
    cp_reasons = tuple(
        dict.fromkeys(r for a in assessments for r in a.no_travel_reasons)
    )
    any_cp_no_travel = any(a.no_travel for a in assessments) or buckets[RiskLevel.NO_TRAVEL] > 0.0

    denom = measured_dist if measured_dist > 0.0 else max(total_distance_miles, 1e-6)
    avg_score = round(weighted_sum / denom, 4) if measured_dist > 0.0 else float(int(peak_cp_risk))

    return RouteRiskSummary(
        total_distance_miles=round(total_distance_miles, 4),
        low_miles=round(buckets[RiskLevel.LOW], 4),
        moderate_miles=round(buckets[RiskLevel.MODERATE], 4),
        high_miles=round(buckets[RiskLevel.HIGH], 4),
        severe_miles=round(buckets[RiskLevel.SEVERE], 4),
        no_travel_miles=round(buckets[RiskLevel.NO_TRAVEL], 4),
        average_risk_score=avg_score,
        overall_risk=peak_cp_risk,
        no_travel=any_cp_no_travel,
        no_travel_reasons=cp_reasons,
    )


@dataclass(frozen=True, slots=True)
class RankedRouteEvaluation:
    rank: int
    is_recommended: bool
    is_safe: bool
    travel_status: str
    route: RouteResult
    risk_summary: RouteRiskSummary
    checkpoints: tuple[object, ...]


def rank_evaluated_routes(
    items: Sequence[tuple[RouteResult, RouteRiskSummary, tuple[object, ...]]],
) -> tuple[list[RankedRouteEvaluation], bool, str, str | None, str]:
    """
    Rank routes strictly by:
    1. Safe (no No Travel) ahead of No Travel
    2. Fewest Severe miles
    3. Fewest High miles
    4. Lowest average risk score
    5. Shortest travel time (duration_minutes)
    """
    if not items:
        return [], False, "NO_ROUTES_AVAILABLE", None, "No candidate routes available."

    ordered = sorted(
        items,
        key=lambda item: (
            item[1].no_travel,
            item[1].severe_miles,
            item[1].high_miles,
            item[1].average_risk_score,
            item[0].duration_minutes,
            item[0].route_id,
        ),
    )

    safe_top = not ordered[0][1].no_travel
    recommended_id = ordered[0][0].route_id if safe_top else None

    ranked: list[RankedRouteEvaluation] = []
    for idx, (route, summary, cps) in enumerate(ordered, start=1):
        is_safe = not summary.no_travel
        is_rec = safe_top and idx == 1
        ranked.append(
            RankedRouteEvaluation(
                rank=idx,
                is_recommended=is_rec,
                is_safe=is_safe,
                travel_status="SAFE" if is_safe else "NO_TRAVEL",
                route=route,
                risk_summary=summary,
                checkpoints=cps,
            )
        )

    if safe_top and recommended_id is not None:
        top = ranked[0]
        rec_status = "SAFE_ROUTE_RECOMMENDED"
        rec_msg = (
            f"Recommended {recommended_id}: {top.risk_summary.severe_miles:.2f} Severe mi, "
            f"{top.risk_summary.high_miles:.2f} High mi, avg risk {top.risk_summary.average_risk_score:.2f}, "
            f"{top.route.duration_minutes:.1f} min."
        )
    else:
        rec_status = "NO_SAFE_ROUTE_AVAILABLE"
        rec_msg = (
            "No safe route is available: every candidate route encounters No Travel weather conditions."
        )

    return ranked, safe_top, rec_status, recommended_id, rec_msg
