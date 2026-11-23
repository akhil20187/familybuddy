# Calendar, part A

Date: 23 Nov 2026 · Approved by the owner in chat ("Yes, build part A")
Designs: `docs/designs/look-f/` (F-Calendar, F-Caught).

## What it does

1. **Kids as family members.** In Me → Family, add a child: a name, and optionally a class such as "3B". Each person gets their own colour. Kids have no account yet.
2. **A Calendar tab, as in F-Calendar.**
   - The month, with a coloured dot for each person on days that have something.
   - Filter chips: Everyone, each person, and Just me.
   - A day-by-day list below. A **Join** button shows when an event has a link.
   - A **+** to add an event: what, who, date, time (optional), repeat weekly, place or link.
   - Tap an event to edit or delete it.
3. **Upload a school PDF or photo.** You pick the file and say who it is for. Buddy reads it and shows a review list of what it found, in the style of F-Caught. Untick anything wrong, tap a row to fix it, then tap **Add to calendar**. Nothing is saved until you confirm.
4. **Buddy in chat** can add, find, change and remove events: "Riya has drawing every Wed at 5 on Zoom", "what's on this week?".

## Decisions

- **The bot owns the calendar and the people**, like it owns the lists, in `calendar.json` and `people.json` next to its other data. That way Buddy's chat tools and the app see the same thing. The server checks who is signed in and passes requests through the bot's private door.
- **Event shape:**
  - `id`, `title`, `date` (YYYY-MM-DD), optional `end_date` for spans such as holidays
  - optional `time` and `end_time` (HH:MM)
  - `who` (a list of names; empty means the whole family)
  - `repeat` (none, or "weekly")
  - `place`, `link`, `note`
  - `added_by`, and `source` ("app", "chat" or "upload")
- **Reading a file** is one model call. The model is asked for a JSON list of events, and the reply is parsed carefully. Text after the list is ignored, and anything malformed is dropped.
- **Not in part A:** the timetable screen with periods, the Kids' classes screen, alerts before classes, and catching events from email.
