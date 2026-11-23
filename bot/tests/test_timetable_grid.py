"""Checks for reading a grid timetable (the aSc Timetables layout many schools use) from a PDF's
word positions and grid lines, with no AI. Uses a made-up grid, not a real school's file."""

import timetable_grid as grid

# Column lines at x = 100, 150, 200, 250, 300 → four periods.
XS = [100, 150, 200, 250, 300]
TIMES = [("8:00", "8:20"), ("8:20", "8:50"), ("8:50", "9:20"), ("9:20", "9:50")]
ROW_TOP = {"Mo": 100, "Tu": 180}  # each row is 80 tall


def word(text, x0, top, size=13.7, width=None):
    return {"text": text, "x0": x0, "x1": x0 + (width or 6 * len(text)), "top": top, "bottom": top + size, "size": size}


def header_words():
    found = []
    for i, (a, b) in enumerate(TIMES):
        left = XS[i] + 5
        found += [word(a, left, 70, 6.6, 12), word("-", left + 14, 70, 6.6, 3), word(b, left + 19, 70, 6.6, 12)]
    return found


def day_words():
    return [word(d, 20, top + 30, 27.4, 30) for d, top in ROW_TOP.items()]


def vlines(row, boundaries):
    top = ROW_TOP[row]
    return [{"x": x, "top": top, "bottom": top + 80} for x in boundaries]


def header_lines():
    return [{"x": x, "top": 60, "bottom": 100} for x in XS]


def test_a_grid_with_merged_boxes_and_broken_words_is_read_exactly():
    words = header_words() + day_words() + [
        # Monday: Assembly (split over two lines), Breakfast, then "2L" across periods 3-4 with a teacher.
        word("Asse", 105, 120), word("mbly", 105, 136),
        word("Breakf", 152, 120), word("ast", 152, 136),
        word("2L", 220, 125), word("SUMALATHA", 255, 160, 6.6, 40),
        # Tuesday: Assembly, an empty period 2, then Maths and Evs with teachers.
        word("Assembly", 105, 200),
        word("Maths", 205, 205), word("Arathi", 220, 240, 6.6, 25),
        word("Evs", 255, 205), word("Pavitraa", 265, 240, 6.6, 30),
    ]
    lines = header_lines() + vlines("Mo", [100, 150, 200, 300]) + vlines("Tu", XS)
    week = grid.parse(words, lines)
    assert week["mon"] == [
        {"start": "08:00", "end": "08:20", "name": "Assembly", "detail": "", "kind": "other"},
        {"start": "08:20", "end": "08:50", "name": "Breakfast", "detail": "", "kind": "food"},
        {"start": "08:50", "end": "09:50", "name": "2L", "detail": "SUMALATHA", "kind": "subject"},
    ]
    assert [(p["start"], p["name"], p["detail"]) for p in week["tue"]] == [
        ("08:00", "Assembly", ""), ("08:50", "Maths", "Arathi"), ("09:20", "Evs", "Pavitraa"),
    ]
    assert week["wed"] == []


def test_words_ending_with_a_slash_join_without_a_space():
    words = header_words() + day_words() + [word("Dance/", 105, 115), word("Music", 105, 131),
                                             word("Babu Rao /", 105, 160, 6.6, 40), word("GANGA", 105, 168, 6.6, 25)]
    lines = header_lines() + vlines("Mo", XS) + vlines("Tu", XS)
    mon = grid.parse(words, lines)["mon"]
    assert (mon[0]["name"], mon[0]["detail"]) == ("Dance/Music", "Babu Rao / GANGA")


def test_afternoon_times_written_without_am_pm_stay_right():
    times = [("12:30", "13:00"), ("1:00", "1:30")]
    words = day_words()
    for i, (a, b) in enumerate(times):
        words += [word(a, XS[i] + 5, 70, 6.6, 14), word("-", XS[i] + 20, 70, 6.6, 3), word(b, XS[i] + 25, 70, 6.6, 14)]
    words += [word("Lunch", 105, 120), word("Evs", 155, 120)]
    lines = [{"x": x, "top": 60, "bottom": 260} for x in XS[:3]]
    mon = grid.parse(words, lines)["mon"]
    assert [(p["start"], p["end"], p["name"]) for p in mon] == [("12:30", "13:00", "Lunch"), ("13:00", "13:30", "Evs")]


def test_a_page_that_is_not_a_grid_gives_nothing():
    assert grid.parse([word("Dear parents", 50, 50)], []) is None


def test_a_subject_that_looks_like_a_day_name_is_still_a_subject():
    words = header_words() + day_words() + [word("WE", 205, 205), word("Maths", 105, 120)]
    lines = header_lines() + vlines("Mo", XS) + vlines("Tu", XS)
    week = grid.parse(words, lines)
    assert [p["name"] for p in week["tue"]] == ["WE"]
    assert [p["name"] for p in week["mon"]] == ["Maths"]
