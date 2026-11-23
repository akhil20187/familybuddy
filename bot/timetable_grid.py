"""Read a grid timetable from a PDF exactly, with no AI.

Many schools make their timetable with aSc Timetables: days down the left (Mo, Tu, ...),
numbered periods across the top with times ("8:00 - 8:20"), lessons in boxes that may span
several periods, the subject in big type and the teacher in small type. Pulled out as plain
text that layout is scrambled, so instead this reads where each word sits and where the grid
lines are:

  1. each period column is matched to its times along the top,
  2. each day's row is found from the day names on the left,
  3. inside each row, the vertical lines show which boxes span which periods,
  4. the big words in a box are the subject and the small words the teacher.

parse() returns {"mon": [periods], ...}, or None when the page doesn't look like such a grid
(then the AI reader is used instead). from_pdf() runs the reading in a second copy of Python,
stopped if it takes too long, like attachments.pdf_words, so a hostile PDF can't hang the bot.
"""

import json
import os
import re
import subprocess
import sys

DAY_NAMES = {
    "mo": "mon", "mon": "mon", "monday": "mon",
    "tu": "tue", "tue": "tue", "tues": "tue", "tuesday": "tue",
    "we": "wed", "wed": "wed", "wednesday": "wed",
    "th": "thu", "thu": "thu", "thur": "thu", "thurs": "thu", "thursday": "thu",
    "fr": "fri", "fri": "fri", "friday": "fri",
    "sa": "sat", "sat": "sat", "saturday": "sat",
}
DAYS = ["mon", "tue", "wed", "thu", "fri", "sat"]
TIME = re.compile(r"^(\d{1,2}):(\d{2})$")
FOOD = re.compile(r"breakfast|lunch|snack|tiffin|meal", re.IGNORECASE)
OTHER = re.compile(r"assembly|break|recess|zero|dear time|home time|dispersal|prayer", re.IGNORECASE)
SECONDS = 20


def centre(w):
    return (w["x0"] + w["x1"]) / 2, (w["top"] + w["bottom"]) / 2


def as_24h(times):
    """'8:00', ..., '12:30', '1:00' -> '08:00', ..., '12:30', '13:00' (school days run forward)."""
    out, last = [], -1
    for text in times:
        hour, minute = (int(x) for x in TIME.match(text).groups())
        if hour < 12 and hour * 60 + minute < last and hour + 12 < 24:
            hour += 12
        last = hour * 60 + minute
        out.append(f"{hour:02d}:{minute:02d}")
    return out


def join_lines(lines):
    """Join a box's lines: 'Asse'+'mbly' -> 'Assembly', 'Dance/'+'Music' -> 'Dance/Music', else a space."""
    text = ""
    for line in lines:
        if not text:
            text = line
        elif (text[-1].islower() and line[:1].islower()) or (text.endswith("/") and not text.endswith(" /")):
            text += line
        else:
            text += " " + line
    return text


def lines_of(words):
    """Group words into lines by height on the page, each line read left to right."""
    rows = []
    for w in sorted(words, key=lambda w: (round(w["top"]), w["x0"])):
        if rows and abs(rows[-1][0]["top"] - w["top"]) < 2:
            rows[-1].append(w)
        else:
            rows.append([w])
    return [" ".join(w["text"] for w in sorted(row, key=lambda w: w["x0"])) for row in rows]


def parse(words, lines):
    """words: [{text, x0, x1, top, bottom, size}]; lines: vertical lines [{x, top, bottom}]."""
    # Day names sit on the far left, before any time column, so a subject called "WE" isn't Wednesday.
    all_times = [w for w in words if TIME.match(w["text"])]
    if not all_times:
        return None
    grid_starts = min(w["x0"] for w in all_times)
    days = [w for w in words if w["text"].lower() in DAY_NAMES and w["x1"] < grid_starts]
    if len(days) < 2:
        return None
    days.sort(key=lambda w: w["top"])
    left_edge = max(w["x1"] for w in days)
    first_row_top = min(w["top"] for w in days)

    # Times along the top, in pairs: start and end of each period.
    stamps = sorted((w for w in words if TIME.match(w["text"]) and w["bottom"] < first_row_top), key=lambda w: w["x0"])
    if len(stamps) < 4 or len(stamps) % 2:
        return None
    clock = as_24h([w["text"] for w in stamps])
    periods = []
    for i in range(0, len(stamps), 2):
        x = (stamps[i]["x0"] + stamps[i + 1]["x1"]) / 2
        periods.append({"start": clock[i], "end": clock[i + 1], "x": x})

    # Column edges from the vertical lines; each period lies between two of them.
    edges = sorted({round(l["x"]) for l in lines if l["x"] > left_edge - 2})
    for p in periods:
        lower = [e for e in edges if e <= p["x"]]
        upper = [e for e in edges if e > p["x"]]
        if not lower or not upper:
            return None
        p["left"], p["right"] = lower[-1], upper[0]

    # Each day's row: halfway to the next day's name either side.
    centres = [centre(w)[1] for w in days]
    week = {d: [] for d in DAYS}
    header_ids = {id(w) for w in stamps}
    for i, day in enumerate(days):
        above = (centres[i] - (centres[i + 1] - centres[i]) / 2) if i == 0 else (centres[i - 1] + centres[i]) / 2
        below = (centres[i] + (centres[i] - centres[i - 1]) / 2) if i == len(days) - 1 else (centres[i] + centres[i + 1]) / 2
        middle = centres[i]
        # The vertical lines that cross this row mark where its boxes start and end.
        row_edges = sorted({round(l["x"]) for l in lines if l["top"] <= middle <= l["bottom"] and l["x"] > left_edge - 2})
        if len(row_edges) < 2:
            row_edges = sorted({p["left"] for p in periods} | {p["right"] for p in periods})
        in_row = [w for w in words if above <= centre(w)[1] < below and id(w) not in header_ids and w is not day
                  and centre(w)[0] > left_edge]
        for left, right in zip(row_edges, row_edges[1:]):
            covered = [p for p in periods if left <= p["x"] < right]
            boxed = [w for w in in_row if left <= centre(w)[0] < right]
            if not covered or not boxed:
                continue
            biggest = max(w["size"] for w in boxed)
            subject = [w for w in boxed if w["size"] >= biggest * 0.75]
            teacher = [w for w in boxed if w["size"] < biggest * 0.75]
            name = join_lines(lines_of(subject))[:60]
            kind = "food" if FOOD.search(name) else "other" if OTHER.search(name) else "subject"
            week[DAY_NAMES[day["text"].lower()]].append({
                "start": covered[0]["start"], "end": covered[-1]["end"], "name": name,
                "detail": join_lines(lines_of(teacher))[:120], "kind": kind,
            })
    for day in week:
        week[day].sort(key=lambda p: p["start"])
    return week if any(week.values()) else None


def read_page(data):
    """In the second copy of Python: the first page's words and vertical lines, then parse()."""
    import io
    import pdfplumber
    page = pdfplumber.open(io.BytesIO(data)).pages[0]
    words = page.extract_words(extra_attrs=["size"])
    lines = [{"x": l["x0"], "top": l["top"], "bottom": l["bottom"]} for l in page.lines if abs(l["x0"] - l["x1"]) < 1]
    for r in page.rects:  # boxes drawn as rectangles have vertical edges too
        lines += [{"x": r["x0"], "top": r["top"], "bottom": r["bottom"]}, {"x": r["x1"], "top": r["top"], "bottom": r["bottom"]}]
    return parse(words, lines)


def from_pdf(data):
    """The week from a grid timetable PDF, or None if it isn't one (or can't be read safely)."""
    try:
        done = subprocess.run([sys.executable, os.path.abspath(__file__)], input=data, capture_output=True, timeout=SECONDS)
        return json.loads(done.stdout).get("week")
    except (subprocess.TimeoutExpired, OSError, ValueError):
        return None


def main():
    try:
        import resource
        resource.setrlimit(resource.RLIMIT_AS, (1_000_000_000, 1_000_000_000))
    except Exception:
        pass
    try:
        week = read_page(sys.stdin.buffer.read())
    except Exception:
        week = None
    print(json.dumps({"week": week}))


if __name__ == "__main__":
    main()
