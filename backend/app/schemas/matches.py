# backend/app/schemas/matches.py
from __future__ import annotations

from datetime import date, datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field, field_validator

MatchSystemLiteral = Literal["5-1", "6-2", "4-2", "6-3"]
MatchFormatLiteral = Literal["bo3", "bo5"]
MatchStatusLiteral = Literal["draft", "ready", "live", "finished", "cancelled"]
MatchPositionLiteral = Literal["S", "OH", "MB", "OPP", "L"]

MAX_MATCH_ROSTER = 14


class MatchCreate(BaseModel):
    opponent_name: Optional[str] = None
    match_date: Optional[date] = None
    venue: Optional[str] = None
    system: MatchSystemLiteral = "5-1"
    format: MatchFormatLiteral = "bo5"
    notes: Optional[str] = None


class MatchUpdate(BaseModel):
    opponent_name: Optional[str] = None
    match_date: Optional[date] = None
    venue: Optional[str] = None
    system: Optional[MatchSystemLiteral] = None
    format: Optional[MatchFormatLiteral] = None
    notes: Optional[str] = None
    status: Optional[MatchStatusLiteral] = None
    video_url: Optional[str] = None


class MatchRosterPlayerIn(BaseModel):
    athlete_id: int
    jersey_number: int = Field(..., ge=0, le=99)
    position: MatchPositionLiteral
    sort_order: int = 0


class MatchRosterPut(BaseModel):
    players: list[MatchRosterPlayerIn] = Field(default_factory=list)

    @field_validator("players")
    @classmethod
    def validate_players(cls, value: list[MatchRosterPlayerIn]) -> list[MatchRosterPlayerIn]:
        if len(value) > MAX_MATCH_ROSTER:
            raise ValueError(f"Максимум {MAX_MATCH_ROSTER} състезатели")
        athlete_ids = [p.athlete_id for p in value]
        if len(set(athlete_ids)) != len(athlete_ids):
            raise ValueError("Дублиран състезател в състава")
        jerseys = [p.jersey_number for p in value]
        if len(set(jerseys)) != len(jerseys):
            raise ValueError("Дублиран номер на екип")
        return value


class MatchRosterPlayerRead(BaseModel):
    id: int
    athlete_id: int
    athlete_name: str
    jersey_number: int
    position: MatchPositionLiteral
    sort_order: int


class MatchLineupSlotIn(BaseModel):
    zone: int = Field(..., ge=1, le=6)
    athlete_id: int


class MatchLineupPut(BaseModel):
    slots: list[MatchLineupSlotIn]
    libero_athlete_id: Optional[int] = None

    @field_validator("slots")
    @classmethod
    def validate_slots(cls, value: list[MatchLineupSlotIn]) -> list[MatchLineupSlotIn]:
        if len(value) != 6:
            raise ValueError("Нужни са точно 6 зони за стартовата шестица")
        zones = [s.zone for s in value]
        if sorted(zones) != [1, 2, 3, 4, 5, 6]:
            raise ValueError("Зоните трябва да са 1–6 без повторение")
        athlete_ids = [s.athlete_id for s in value]
        if len(set(athlete_ids)) != 6:
            raise ValueError("Дублиран състезател в шестицата")
        return value


class MatchCourtPlayerRead(BaseModel):
    zone: int
    zone_label: str
    athlete_id: int
    athlete_name: str
    jersey_number: int
    position: MatchPositionLiteral
    role: Optional[str] = None  # A/O/P… или S1/S2… според схемата


class MatchBenchPlayerRead(BaseModel):
    """Резерва / играч извън текущия дисплей на корта."""

    athlete_id: int
    athlete_name: str
    jersey_number: int
    position: MatchPositionLiteral | str
    reason: Literal["bench", "off_court"] = "bench"


class MatchLiveSubIn(BaseModel):
    """Смяна: out напуска шестицата, in влиза на неговото място в R1 слота."""

    out_athlete_id: int
    in_athlete_id: int


class MatchLiveDoubleSubOpenIn(BaseModel):
    """Двойна смяна 5-1: нов Р на мястото на Д, нов Д на мястото на Р."""

    setter_in_athlete_id: int
    opposite_in_athlete_id: int


class MatchLiveDoubleSubRead(BaseModel):
    active: bool = False
    starter_setter_id: Optional[int] = None
    starter_opposite_id: Optional[int] = None
    reserve_setter_id: Optional[int] = None
    reserve_opposite_id: Optional[int] = None
    starter_setter_name: Optional[str] = None
    starter_opposite_name: Optional[str] = None


class MatchLineupRead(BaseModel):
    slots: list[MatchCourtPlayerRead] = Field(default_factory=list)
    libero: Optional[MatchCourtPlayerRead] = None
    complete: bool = False


class MatchRotationRead(BaseModel):
    rotation: int
    slots: list[MatchCourtPlayerRead]
    libero: Optional[MatchCourtPlayerRead] = None


class MatchRead(BaseModel):
    id: int
    team_id: int
    competition_id: Optional[int] = None
    opponent_name: Optional[str] = None
    match_date: Optional[date] = None
    venue: Optional[str] = None
    system: MatchSystemLiteral
    format: MatchFormatLiteral = "bo5"
    status: MatchStatusLiteral
    notes: Optional[str] = None
    video_url: Optional[str] = None
    roster_count: int = 0
    has_lineup: bool = False
    created_at: Optional[datetime] = None
    updated_at: Optional[datetime] = None


class MatchDetailRead(MatchRead):
    roster: list[MatchRosterPlayerRead] = Field(default_factory=list)
    lineup: MatchLineupRead = Field(default_factory=MatchLineupRead)
    rotations: list[MatchRotationRead] = Field(default_factory=list)


MatchStatActionLiteral = Literal[
    "kill",
    "ace",
    "serve_in",
    "block",
    "block_touch",
    "block_error",
    "attack_error",
    "attack_zero",
    "error",
    "dig",
    "dig_plus",
    "dig_zero",
    "dig_minus",
    "set_hash",
    "set_plus",
    "set_minus",
    "set_error",
    "pass_0",
    "pass_1",
    "pass_2",
    "pass_3",
    "free_ball",
    "pass_error",
    "opp_point",
    "our_point",
    "opp_error",
    "team_error",
    "indiv_error",
    "substitution",
]


class MatchLiveStart(BaseModel):
    we_serve: bool = True
    rotation: int = Field(default=1, ge=1, le=6)
    set_number: int = Field(default=1, ge=1, le=5)


class MatchLiveScoreIn(BaseModel):
    side: Literal["us", "opp"]


class MatchLiveStatIn(BaseModel):
    action: MatchStatActionLiteral
    athlete_id: Optional[int] = None
    apply_score: bool = True


class MatchLiveEventRead(BaseModel):
    id: int
    athlete_id: Optional[int] = None
    athlete_name: Optional[str] = None
    related_athlete_id: Optional[int] = None
    related_athlete_name: Optional[str] = None
    action: MatchStatActionLiteral
    rotation: int
    our_score: int
    opp_score: int
    we_serve: bool
    scored_for: Optional[str] = None
    created_at: Optional[datetime] = None


class MatchLiveSetRead(BaseModel):
    id: int
    set_number: int
    our_score: int
    opp_score: int
    rotation: int
    we_serve: bool
    start_rotation: int = 1
    start_we_serve: bool = True
    status: str


class MatchLiveSetSummary(BaseModel):
    set_number: int
    our_score: int
    opp_score: int
    status: str


class MatchLiveStateRead(BaseModel):
    match_id: int
    team_id: int
    opponent_name: Optional[str] = None
    system: MatchSystemLiteral
    format: MatchFormatLiteral = "bo5"
    status: MatchStatusLiteral
    phase: Literal["base", "serve", "receive"] = "serve"
    set: Optional[MatchLiveSetRead] = None
    sets: list[MatchLiveSetSummary] = Field(default_factory=list)
    sets_won_us: int = 0
    sets_won_opp: int = 0
    sets_to_win: int = 3
    max_sets: int = 5
    needs_set_start: bool = False
    can_edit_lineup: bool = False
    match_won_by: Optional[Literal["us", "opp"]] = None
    input_locked: bool = False
    share_token: Optional[str] = None
    court_positions: dict = Field(default_factory=dict)
    court: list[MatchCourtPlayerRead] = Field(default_factory=list)
    libero: Optional[MatchCourtPlayerRead] = None
    bench: list[MatchBenchPlayerRead] = Field(default_factory=list)
    off_court: list[MatchBenchPlayerRead] = Field(default_factory=list)
    recent_events: list[MatchLiveEventRead] = Field(default_factory=list)
    can_undo: bool = False
    double_sub: Optional[MatchLiveDoubleSubRead] = None


class MatchLivePhaseIn(BaseModel):
    phase: Literal["base", "serve", "receive"]


class MatchLiveLockIn(BaseModel):
    locked: bool = True


class MatchLiveShareRead(BaseModel):
    share_token: str
    share_path: str  # /watch/{token}?mode=stats


class MatchLivePositionsIn(BaseModel):
    """Ключ rotation:phase → zone → {x,y} %."""

    rotation: int = Field(..., ge=1, le=6)
    phase: Literal["base", "serve", "receive"]
    positions: dict[str, dict[str, float]] = Field(default_factory=dict)


class MatchPublicLiveRead(BaseModel):
    """Публичен spectator payload — без чувствителни coach-only полета."""

    opponent_name: Optional[str] = None
    system: MatchSystemLiteral
    format: MatchFormatLiteral = "bo5"
    status: MatchStatusLiteral
    phase: Literal["base", "serve", "receive"] = "serve"
    set: Optional[MatchLiveSetRead] = None
    sets: list[MatchLiveSetSummary] = Field(default_factory=list)
    sets_won_us: int = 0
    sets_won_opp: int = 0
    match_won_by: Optional[Literal["us", "opp"]] = None
    court: list[MatchCourtPlayerRead] = Field(default_factory=list)
    libero: Optional[MatchCourtPlayerRead] = None
    bench: list[MatchBenchPlayerRead] = Field(default_factory=list)
    off_court: list[MatchBenchPlayerRead] = Field(default_factory=list)
    court_positions: dict = Field(default_factory=dict)
    recent_events: list[MatchLiveEventRead] = Field(default_factory=list)
    expired: bool = False
    input_locked: bool = False
    double_sub: Optional[MatchLiveDoubleSubRead] = None


class MatchAthleteStatsRead(BaseModel):
    athlete_id: int
    athlete_name: str = ""
    jersey_number: int = 0
    position: MatchPositionLiteral | str = ""
    kills: int = 0
    attack_zero: int = 0
    attack_err: int = 0
    aces: int = 0
    serve_in: int = 0
    serve_err: int = 0
    blocks: int = 0
    block_touch: int = 0
    block_err: int = 0
    block_total: int = 0
    digs: int = 0
    dig_plus: int = 0
    dig_zero: int = 0
    dig_minus: int = 0
    pass_hash: int = 0
    pass_plus: int = 0
    pass_minus: int = 0
    pass_err: int = 0
    set_hash: int = 0
    set_plus: int = 0
    set_minus: int = 0
    set_err: int = 0
    team_err: int = 0
    indiv_err: int = 0
    attack_attempts: int = 0
    attack_pct: Optional[float] = None
    pass_total: int = 0
    pass_avg: Optional[float] = None
    set_total: int = 0
    set_avg: Optional[float] = None
    points: int = 0
    errors: int = 0
    summary: str = ""


class MatchSideOutRead(BaseModel):
    """Side-out = точка при посрещане; break = точка при наш сервис."""

    side_out_attempts: int = 0
    side_out_won: int = 0
    side_out_pct: Optional[float] = None
    break_attempts: int = 0
    break_won: int = 0
    break_pct: Optional[float] = None
    points_for: int = 0
    points_against: int = 0


class MatchRotationStatsRead(BaseModel):
    rotation: int
    points_for: int = 0
    points_against: int = 0
    side_out_attempts: int = 0
    side_out_won: int = 0
    side_out_pct: Optional[float] = None
    break_attempts: int = 0
    break_won: int = 0
    break_pct: Optional[float] = None
    point_diff: int = 0


class MatchSubHistoryRead(BaseModel):
    """Една смяна: излиза → влиза."""

    id: int
    set_number: int = 1
    rotation: int = 1
    our_score: int = 0
    opp_score: int = 0
    out_athlete_id: Optional[int] = None
    out_athlete_name: str = ""
    out_jersey: int = 0
    in_athlete_id: Optional[int] = None
    in_athlete_name: str = ""
    in_jersey: int = 0
    created_at: Optional[datetime] = None


class MatchSetStatsRead(BaseModel):
    set_number: int
    our_score: int
    opp_score: int
    status: str
    athletes: list[MatchAthleteStatsRead] = Field(default_factory=list)
    side_out: Optional[MatchSideOutRead] = None
    by_rotation: list[MatchRotationStatsRead] = Field(default_factory=list)
    substitutions: list[MatchSubHistoryRead] = Field(default_factory=list)
    opp_errors: int = 0
    opp_points: int = 0


class MatchReportRead(BaseModel):
    match_id: int
    team_id: int
    team_name: Optional[str] = None
    opponent_name: Optional[str] = None
    match_date: Optional[date] = None
    venue: Optional[str] = None
    system: MatchSystemLiteral
    format: MatchFormatLiteral = "bo5"
    status: MatchStatusLiteral
    sets_won_us: int = 0
    sets_won_opp: int = 0
    match_won_by: Optional[Literal["us", "opp"]] = None
    sets: list[MatchLiveSetSummary] = Field(default_factory=list)
    athletes: list[MatchAthleteStatsRead] = Field(default_factory=list)
    by_set: list[MatchSetStatsRead] = Field(default_factory=list)
    side_out: Optional[MatchSideOutRead] = None
    by_rotation: list[MatchRotationStatsRead] = Field(default_factory=list)
    substitutions: list[MatchSubHistoryRead] = Field(default_factory=list)
    insights: list[str] = Field(default_factory=list)
    event_count: int = 0
    video_url: Optional[str] = None
    opp_errors: int = 0
    opp_points: int = 0


MatchVideoCodingActionLiteral = Literal[
    "kill",
    "ace",
    "serve_in",
    "block",
    "block_touch",
    "block_error",
    "attack_error",
    "attack_zero",
    "error",
    "dig",
    "dig_plus",
    "dig_zero",
    "dig_minus",
    "set_hash",
    "set_plus",
    "set_minus",
    "set_error",
    "pass_1",
    "pass_2",
    "pass_3",
    "pass_error",
    "free_ball",
    "opp_point",
    "opp_error",
    "indiv_error",
]


class MatchVideoUrlPut(BaseModel):
    video_url: Optional[str] = None


class MatchVideoCodingProposalCreate(BaseModel):
    action: MatchVideoCodingActionLiteral
    athlete_id: Optional[int] = None
    set_id: Optional[int] = None
    video_offset_sec: int = Field(default=0, ge=0, le=86400)
    note: Optional[str] = Field(default=None, max_length=255)


class MatchVideoCodingProposalRead(BaseModel):
    id: int
    match_id: int
    set_id: Optional[int] = None
    set_number: Optional[int] = None
    athlete_id: Optional[int] = None
    athlete_name: Optional[str] = None
    jersey_number: Optional[int] = None
    action: MatchVideoCodingActionLiteral
    video_offset_sec: int = 0
    status: Literal["pending", "approved", "rejected"]
    source: Literal["manual", "ai"] = "manual"
    note: Optional[str] = None
    approved_event_id: Optional[int] = None
    created_at: Optional[datetime] = None
    reviewed_at: Optional[datetime] = None


class MatchVideoCodingSetOption(BaseModel):
    id: int
    set_number: int
    our_score: int = 0
    opp_score: int = 0
    status: str = "finished"


class MatchVideoCodingStateRead(BaseModel):
    match_id: int
    team_id: int
    opponent_name: Optional[str] = None
    status: MatchStatusLiteral
    video_url: Optional[str] = None
    roster: list[MatchRosterPlayerRead] = Field(default_factory=list)
    sets: list[MatchVideoCodingSetOption] = Field(default_factory=list)
    proposals: list[MatchVideoCodingProposalRead] = Field(default_factory=list)
    pending_count: int = 0
