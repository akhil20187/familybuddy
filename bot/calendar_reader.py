"""Read a school calendar PDF or photo into events for the family to review.

One model call, with no tools: the model is asked for a JSON list of events.
Nothing is saved here. The app shows what was found, the family checks it,
and only then are the chosen events added (family_calendar.add_event).
"""

import json
import re

import attachments
import family_calendar

ASK = (
    "This is a school calendar, timetable notice or event list. Today is {today}. "
    "List every dated event in it: holidays, exams, events, meetings, due dates, closures. "
    "Reply with ONLY a JSON list, no other words. Each item: "
    '{{"title": short name, "date": "YYYY-MM-DD", "end_date": "YYYY-MM-DD" only if it spans days, '
    '"time": "HH:MM" 24-hour only if given, "place": only if given, "note": what to bring or do, only if given}}. '
    "Work out the year from today's date when the file leaves it out. "
    "If you find no dated events, reply []."
)


def piece_for(data, kind, filename):
    """The file, ready for the model. Raises attachments.Unreadable for what can't be read."""
    if len(data) > attachments.MAX_FILE_BYTES:
        raise attachments.Unreadable(attachments.TOO_BIG)
    if kind in attachments.PICTURE_KINDS:
        return attachments.photo_piece(data, kind)
    if kind == "application/pdf":
        words, pages_read, pages_in_all = attachments.pdf_words(data)
        return attachments.file_piece(filename, words, pages_read, pages_in_all)
    raise attachments.Unreadable("I can read a PDF or a photo (JPEG, PNG or WebP) of the school calendar.")


def reply_text(reply):
    return "".join(getattr(block, "text", "") for block in getattr(reply, "content", []) or [])


def first_json_list(words):
    """The first [...] in the reply that parses as JSON, or an empty list."""
    for start in [m.start() for m in re.finditer(r"\[", words)]:
        depth = 0
        for end in range(start, len(words)):
            depth += {"[": 1, "]": -1}.get(words[end], 0)
            if depth == 0:
                try:
                    found = json.loads(words[start:end + 1])
                except ValueError:
                    break
                return found if isinstance(found, list) else []
    return []


def read_events(data, kind, filename, for_whom, today, ask):
    """Events found in the file, checked and tidied, with `who` set to for_whom. Not saved."""
    piece = piece_for(data, kind, filename)
    messages = [{"role": "user", "content": [{"type": "text", "text": ASK.format(today=today)}, piece]}]
    found = []
    for item in first_json_list(reply_text(ask(messages, tools=None))):
        if not isinstance(item, dict):
            continue
        link = str(item.get("link") or "")
        if link and not link.lower().startswith(("http://", "https://")):
            item = {**item, "link": ""}  # a file's odd link is dropped, the event is kept
        try:
            event = family_calendar.clean({**item, "who": list(for_whom or [])})
        except ValueError:
            continue  # a broken item is dropped; the rest still come through
        found.append(event)
    return found


TIMETABLE_ASK = (
    "This is a school timetable. Reply with ONLY a JSON object, no other words, with a key for each "
    "school day: \"mon\", \"tue\", \"wed\", \"thu\", \"fri\", \"sat\". Each day is a list of periods in order: "
    '{"start": "HH:MM" 24-hour, "end": "HH:MM" if shown, "name": e.g. "P1 · Maths", "detail": teacher or '
    'what to bring if shown, "kind": "subject", "food" for breakfast/lunch/snacks, or "other" for assembly, '
    'breaks and home time}. Leave a day out if the timetable does not show it.'
)


def first_json_object(words):
    """The first {...} in the reply that parses as a JSON object, or an empty dict."""
    for start in [m.start() for m in re.finditer(r"\{", words)]:
        depth = 0
        for end in range(start, len(words)):
            depth += {"{": 1, "}": -1}.get(words[end], 0)
            if depth == 0:
                try:
                    found = json.loads(words[start:end + 1])
                except ValueError:
                    break
                if isinstance(found, dict):
                    return found
                break
    return {}


def read_timetable(data, kind, filename, ask):
    """A week of periods found in the file, checked and tidied. Not saved."""
    import timetables
    import timetable_grid
    if kind == "application/pdf" and len(data) <= attachments.MAX_FILE_BYTES:
        # A grid timetable (aSc and similar) is read exactly from its layout, with no AI.
        exact = timetable_grid.from_pdf(data)
        if exact:
            return timetables.clean_week(exact, drop_broken=True)
    piece = piece_for(data, kind, filename)
    messages = [{"role": "user", "content": [{"type": "text", "text": TIMETABLE_ASK}, piece]}]
    found = first_json_object(reply_text(ask(messages, tools=None)))
    return timetables.clean_week(found, drop_broken=True)


MENU_ASK = (
    "This is a school food menu. Today is {today}. The family says it is for the week starting {week} "
    "(a Monday). Reply with ONLY a JSON list, no other words. One item per school day: "
    '{{"date": "YYYY-MM-DD" if the menu gives the date, otherwise "day": one of "mon", "tue", "wed", "thu", '
    '"fri", "sat"; "breakfast": what is served, "snack": only if shown, "lunch": what is served, '
    '"note": only if shown, e.g. "special lunch"}}. Keep the words on the menu, short. '
    "Work out the year from today's date when the menu leaves it out. If there is no menu, reply []."
)


def read_menu(data, kind, filename, week, today, ask):
    """School food found in the file, by date ({"YYYY-MM-DD": day}), checked and tidied. Not saved.
    A day given only by its name (Mon, Tue…) goes on the week starting `week`."""
    import food
    piece = piece_for(data, kind, filename)
    messages = [{"role": "user", "content": [{"type": "text", "text": MENU_ASK.format(today=today, week=week)}, piece]}]
    on_week = food.week_dates(week)
    days = {}
    for item in first_json_list(reply_text(ask(messages, tools=None))):
        if not isinstance(item, dict):
            continue
        when = item.get("date") if food.is_day(item.get("date")) else on_week.get(str(item.get("day") or "").lower()[:3])
        day = food.clean_day(item)
        if when and day:
            days[when] = day
    return dict(sorted(days.items()))
