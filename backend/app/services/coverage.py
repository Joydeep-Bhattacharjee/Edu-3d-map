"""Routine coverage (PRD section 4): published sections / expected sections, and when a
building's empty slots may be called "free".

Coverage is counted over all departments that can use a building. A building with no
departments configured is open to every department. If any of them has no expected
sections entered, nobody knows how many routines are missing: coverage is unknown and
rooms can only be "probably free".

Trust is per building, never per semester, and a building with no published class at all
is "unknown". A master import is not a shortcut: it marks its sections as expected and
published, so it counts for the departments in the file and for nobody else.

A section counts once its routine looks complete. One class out of twelve says nothing about
the other eleven slots, so a routine far shorter than its department's others is "thin" and
does not count. An official routine is taken at its word.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass
from statistics import median

from sqlalchemy import case, func, select
from sqlalchemy.orm import Session

from app.config import Settings
from app.domain import ACTIVE_SESSION_STATUSES, SessionSource
from app.models import (
    Building,
    BuildingDepartment,
    Campus,
    ClassSession,
    Room,
    Section,
    Semester,
    SessionSection,
)


THIN_SHARE = 0.5  # of the classes a section of the department usually has


@dataclass(frozen=True)
class CoverageRules:
    threshold: float  # share of expected sections that makes a building's empty slots "free"
    min_section_classes: int

    @classmethod
    def from_settings(cls, settings: Settings) -> CoverageRules:
        return cls(settings.coverage_threshold, settings.min_section_classes)


@dataclass(frozen=True)
class Coverage:
    published: int
    expected: int
    missing_departments: tuple[str, ...] = ()  # use the building, but have no expected sections

    @property
    def ratio(self) -> float | None:
        if self.expected == 0 or self.missing_departments:
            return None
        return self.published / self.expected


@dataclass(frozen=True)
class SectionCoverage:
    section: Section
    classes: int  # published classes a week
    published: bool  # enough of them to count

    @property
    def thin(self) -> bool:
        return self.classes > 0 and not self.published


def _class_counts(db: Session, semester_id: int) -> dict[int, tuple[int, int]]:
    """Published classes per section: all of them, and the official ones."""
    official = case((ClassSession.source == SessionSource.MASTER, 1), else_=0)
    rows = db.execute(
        select(SessionSection.section_id, func.count(), func.sum(official))
        .join(ClassSession, ClassSession.id == SessionSection.session_id)
        .where(
            ClassSession.semester_id == semester_id,
            ClassSession.status.in_(ACTIVE_SESSION_STATUSES),
        )
        .group_by(SessionSection.section_id)
    )
    return {section_id: (total, int(from_master)) for section_id, total, from_master in rows}


def expected_sections(db: Session, semester_id: int) -> list[Section]:
    return list(
        db.scalars(
            select(Section)
            .where(Section.semester_id == semester_id, Section.is_expected.is_(True))
            .order_by(Section.department, Section.batch, Section.label)
        )
    )


def section_coverage(db: Session, semester_id: int, min_classes: int) -> list[SectionCoverage]:
    counts = _class_counts(db, semester_id)
    sections = expected_sections(db, semester_id)
    by_department: dict[str, list[int]] = defaultdict(list)
    for section in sections:
        if section.id in counts:
            by_department[section.department].append(counts[section.id][0])
    needed = {d: max(min_classes, median(totals) * THIN_SHARE) for d, totals in by_department.items()}
    result = []
    for section in sections:
        total, official = counts.get(section.id, (0, 0))
        counted = official > 0 or (total > 0 and total >= needed[section.department])
        result.append(SectionCoverage(section, total, counted))
    return result


def _all_departments(db: Session, semester_id: int) -> set[str]:
    """Every department that uses some building on the semester's calendar."""
    return set(
        db.scalars(
            select(BuildingDepartment.department)
            .join(Building, Building.id == BuildingDepartment.building_id)
            .join(Campus, Campus.id == Building.campus_id)
            .join(Semester, Semester.calendar == Campus.calendar)
            .where(Semester.id == semester_id)
            .distinct()
        )
    )


def coverage_by_building(
    db: Session, semester_id: int, buildings: Iterable[Building], sections: Iterable[SectionCoverage]
) -> dict[int, Coverage]:
    sections = list(sections)
    listed = {s.section.department for s in sections}
    everyone = _all_departments(db, semester_id) | listed
    result: dict[int, Coverage] = {}
    for building in buildings:
        departments = set(building.department_codes) or everyone
        relevant = [s for s in sections if s.section.department in departments]
        result[building.id] = Coverage(
            published=sum(1 for s in relevant if s.published),
            expected=len(relevant),
            missing_departments=tuple(sorted(departments - listed)),
        )
    return result


def buildings_with_classes(db: Session, semester_id: int, building_ids: Iterable[int]) -> set[int]:
    return set(
        db.scalars(
            select(Room.building_id)
            .join(ClassSession, ClassSession.room_id == Room.id)
            .where(
                ClassSession.semester_id == semester_id,
                ClassSession.status.in_(ACTIVE_SESSION_STATUSES),
                Room.building_id.in_(list(building_ids)),
            )
            .distinct()
        )
    )


def is_confident(has_classes: bool, coverage: Coverage, threshold: float) -> bool:
    """Empty slots are "free" (not "probably free") only in a building with published
    classes and enough of its sections' routines."""
    return has_classes and coverage.ratio is not None and coverage.ratio >= threshold
