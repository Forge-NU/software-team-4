"""Turn OpenStreetMap opening_hours text into rows for the opening_hours table.

Handles the common forms, like "Mo-Fr 07:00-22:00; Sa,Su 10:00-18:00", "Sa-Su closed", "24/7",
and times past midnight ("11:00-01:00"). Anything else, like public holidays or months, returns
None so a person can enter those hours by hand.
"""

import re

DAYS = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"]
SECONDS_PER_DAY = 24 * 60 * 60

RULE = re.compile(r"^(?P<days>[A-Za-z,-]+) (?P<times>.+)$")
TIME_RANGE = re.compile(r"^(\d\d):(\d\d)-(\d\d):(\d\d)$")

def parse_days(text: str) -> list[int] | None:
    """ "Mo-Fr" or "Sa,Su" to day numbers, with 0 as Monday."""
    days = []
    for part in text.split(","):
        first, _, last = part.partition("-")
        if first not in DAYS or (last and last not in DAYS):
            return None
        start = DAYS.index(first)
        end = DAYS.index(last) if last else start
        days += [(start + i) % 7 for i in range((end - start) % 7 + 1)]
    return days


def parse_time_range(text: str) -> tuple[int, int] | None:
    """ "07:00-22:00" to seconds after midnight. A close before the open means after midnight."""
    match = TIME_RANGE.match(text)
    if not match:
        return None
    open_h, open_m, close_h, close_m = (int(n) for n in match.groups())
    opens_at = open_h * 3600 + open_m * 60
    closes_at = close_h * 3600 + close_m * 60
    if closes_at <= opens_at:
        closes_at += SECONDS_PER_DAY
    if opens_at >= SECONDS_PER_DAY or closes_at > 2 * SECONDS_PER_DAY:
        return None
    return opens_at, closes_at

def parse_opening_hours(text: str) -> list[tuple[int, int, int]] | None:
    """Returns (day_of_week, opens_at, closes_at) rows, or None if the text can't be read.

    Like OpenStreetMap, a later rule replaces an earlier one for the same days, so
    "Mo-Su 08:00-20:00; Su 10:00-16:00" means Sunday is 10 to 4.
    """
    text = text.strip()
    if text == "24/7":
        return [(day, 0, SECONDS_PER_DAY) for day in range(7)]

    rows = []
    for rule in text.split(";"):
        match = RULE.match(rule.strip())
        if not match:
            return None
        days = parse_days(match["days"])
        if days is None:
            return None

        rows = [row for row in rows if row[0] not in days]
        if match["times"] in ("closed", "off"):
            continue
        for time_range in match["times"].split(","):
            times = parse_time_range(time_range.strip())
            if times is None:
                return None
            rows += [(day, *times) for day in days]
    return sorted(rows)
