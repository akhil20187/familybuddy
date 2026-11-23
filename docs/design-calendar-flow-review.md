# Calendar: design and flow review

Date: 23 Nov 2026. Reviewed against the approved "Look F" designs (F-Calendar, F-Timetable, F-Activities, F-Parent, F-Kid, F-Caught, F-Food), the four screenshots of the current build at 375×812, and the code in `app/src/app/(tabs)/calendar/`.

Nothing was changed in the code. This is a recommendation only, and none of it has been tested in a browser.

## The short version

The calendar is built as three separate islands: a month with events, a timetable screen per child, and a classes screen. No screen shows one whole day for one child. Uploading a timetable does save, but the screen never says so.

The fix is one calendar with two zoom levels and one child page:

1. **Month** (the overall view, F-Calendar as designed).
2. **Day** (new, small): everything on one day in time order, with each child's school day as one row that opens up into periods.
3. **Child page** (F-Timetable as designed): Timetable tab and School events tab, now with week arrows and a "last updated" line.
4. **Kids' classes** (F-Activities as designed).
5. **One Upload screen** for both kinds of file, which always ends on a clear "saved" message.

---

## 1. What's wrong now (worst first)

### A. Uploading a timetable looks like it failed
File: `timetable.tsx`.

1. **No "saved" message.** After Save, the yellow box disappears and the same-looking list stays. Nothing says "saved", how many periods, or when.
2. **The review box appears off screen.** The "Upload timetable" button is at the bottom of an 11-period list. After Buddy reads the file, the yellow "Check every day, then save" box with the Save button appears near the top, under the day strip. You are still scrolled to the bottom, so you see almost no change (only the small × marks vanish).
3. **The draft looks the same as the saved timetable.** Same blocks, same colours. You can't tell "this is new, not saved yet" from "this is what you already had".
4. **Errors show at the top** (under the tabs), also off screen from the button you pressed.
5. **Saving replaces the whole week without saying so,** and there is no "last updated" line to check later.
6. **Reading can take a minute or two** and only a small grey line says so.

### B. You can't move between weeks, and moving between months is awkward
1. **Timetable day strip is fixed to this week** (`thisWeek()` in `timetable.tsx`). No arrows, no swipe. This is the owner's complaint.
2. **On a Sunday the strip shows the week that just ended** and selects Monday, because Sunday is not in the strip and the code falls back to "mon".
3. **Month arrows float on their own line,** far from the word "November", sitting over the M and S columns. They read as decoration, not as "previous / next month".
4. **No way back to today** after moving months, and no swipe.
5. **No year in the title** for the current year.
6. **The list under the month stops at the month's end.** On 23 Nov it shows one item. On 30 Nov it would be empty even though the dentist is on 3 Dec.
7. **Tapping a date does not show that date.** It shows "from that day to the end of the month", then adds a "Show from today" link to undo it. Tapping an empty date says "Nothing from that day on this month".
8. **A multi-day event gets one dot.** The server returns a span (say Winter break, 24 Dec – 1 Jan) once, on its first day, so the other days look free in the grid.

### C. One child's day is split across three screens
1. **School periods never appear on the calendar.** The month and its list show events and classes only. To know Aarav's Tuesday you open the calendar for events, then his timetable for periods, then Kids' classes for the class details.
2. **The timetable strip has no event dots** (the design shows one on Saturday for Sports day), so the timetable doesn't know about holidays or events either.
3. **"School events" is really "everything for Aarav".** The screenshot shows "Aarav's Dentist Appointment" under School events. The tag (Event, Due, Holiday…) is guessed from the title.
4. **A dead-end instruction:** the School events tab says "Upload the school calendar on the Calendar tab" instead of giving a button.
5. **Two different "Upload" buttons.** The one in the calendar header only takes a school calendar. The timetable one is at the bottom of another screen. Nothing tells you which is which.

### D. Clipped rows and "admin" (calendar-month screenshot)
1. **The people chips are cut off mid-word** ("Aarv") 20px before the screen edge. The design lets the row run off the right edge of the screen, which reads as "scroll me". The build clips it inside the page margin, which reads as broken.
2. **The red link row is cut off mid-word too** ("Aarvi's time"). This row is not in the design. It gets one link longer for every child.
3. **"admin" shows as a family person,** as the first chip after Everyone, and also in the "Who it's for" choices on the event and upload screens. It is a sign-in account, not a family member.
4. **Grown-ups come before kids** in the chips. The design puts kids first, since most events are theirs.

### E. Editing periods is risky and clumsy
1. **Every period has a × that deletes on one tap,** with no "are you sure" and no undo. Eleven of them down the right edge.
2. **You can't change a period.** You have to delete it and type it again.
3. **Adding a period means typing "08:10" by hand,** in 24-hour time, in a form at the very bottom.

### F. Look of the timetable (timetable-day screenshot)
1. **Time is shown twice** on every row: "08:00" on the left and "08:00 – 08:20" inside the block.
2. **24-hour times with leading zeros** ("08:00", "13:00") while the calendar says "7 am". The design uses "7:50", "1:10".
3. **Raw text from the school file:** teachers in capitals ("SUMALATHA", "GANGA"), mixed with "Nalini", "Pavitraa"; subjects as "Evs", "Dan", "2L", "CT&ICT".
4. **Rows are taller and looser than the design,** so 11 periods need about two screens. The design fits 10 on one.
5. **Today is only an underline** when another day is picked.
6. **"school (unspecified)"** leaks into the School events list as a place.

### G. Kids' classes (kids-classes screenshot)
1. **No + button.** The design has a red + to add a class. Today you must know to go back, tap +, and turn on "Every week".
2. **No "Next up" card** (design: "NEXT · TODAY 5:00 PM · Riya · Drawing class · Join").
3. **It lists everyone's weekly events,** grown-ups and "Whole family" too, under the heading "Kids' classes".
4. **A class on two days needs two separate events,** so the design's "Every Mon and Wed" can't be shown.
5. **No Map button in the calendar list** (the design has one); only Join is built.

### H. Smaller things
1. **Uploading a school calendar also gives no confirmation.** After "Add 14 to the calendar" you land on the current month, where the new December events are not visible.
2. **The timetable is stored under the child's name.** Rename the child in Me → Family and the timetable is orphaned.
3. **Opening an event more than 200 days away fails** with "couldn't be found" (`event.tsx` only looks 200 days either side).
4. **The back link always says "‹ Calendar",** wherever you came from.

---

## 2. The recommended structure

### The map

```
Calendar tab
├─ Month            (overall view)            calendar/index.tsx
│   ├─ tap a date ───────────────► Day
│   ├─ "Kids' classes" ──────────► Kids' classes
│   └─ + ──► New event · New weekly class · Upload a file
├─ Day              (one day, everything)     calendar/day.tsx   (new)
│   └─ open a School row ► periods ► "Aarav's timetable ›" ──► Child page
├─ Child page       (Timetable | School events) calendar/timetable.tsx
├─ Kids' classes                              calendar/classes.tsx
├─ Event            (add / change)            calendar/event.tsx
└─ Upload           (school calendar OR timetable → check → save) calendar/upload.tsx
```

### One rule for moving through time, on every screen

- **Swipe left or right** on the month grid or the week strip to go forward or back.
- **Arrows as well,** for people who don't think to swipe: ‹ and › at the two ends.
- **A "Today" link** appears only when you are away from today, and takes you back.

The F designs don't show month or week movement on the calendar or timetable. F-Food does ("‹ This week · 18 – 22 Nov ›"), so this copies that pattern. *This is an addition.*

### People, and "admin"

Chips, in this order: **Everyone · kids (Aarav, Aarvi) · other grown-ups · Just me.** The row runs off the right edge of the screen, as in the design.

"admin" is hidden: any account whose name is "admin" is left out of chips, dots and "Who it's for" choices. If that account is used by a real person, they should give it a real name in Me, and it will then appear.

---

### Screen 1: Month (F-Calendar)

**Purpose:** the overall view. What's coming for the family, and which days are busy.

**How you get there:** the Calendar tab.

**Top to bottom:**

1. **Header row,** exactly as designed: `November` · `Kids' classes` (red link) · red **+**. The year shows in small grey after the month only when it isn't this year ("January 2027"). The white "Upload" button is removed; uploading moves into +.
2. **People chips:** `Everyone` `● Aarav` `● Aarvi` `● Priya` `Just me`.
3. **When a child's chip is selected,** one line appears under the chips: `Aarav · Class 3B · Timetable and school events ›`. This replaces the clipped red link row. *Addition.*
4. **Month grid,** M T W T F S S, a dot per person under each date (up to three). Today is the black square. A multi-day event puts its dot on every day it covers.
5. **Month footer,** one quiet line under the grid: `‹ October` on the left, `Today` in the middle (only when away), `December ›` on the right. *Addition.*
6. **The list,** day by day, as designed:
   - `Today · Mon 23`
     - `Aarav · School` — `8:00 am – 3:30 pm · 11 periods` ›
     - `Aarvi · School` — `8:00 am – 3:30 pm · 11 periods` ›
   - `Tomorrow · Tue 24` — the same two School rows
   - `Fri 27` — `Aarav · Swimming` — `7:00 am · every week · Club pool` · **Map**
   - `Thu 3 Dec` — `Aarav · Dentist` — `4:00 pm`
   - `Fri 4 Dec` — `Aarav · Annual Day rehearsal` — `School · stays till 3 pm`

   School rows show under **Today and Tomorrow only,** so they don't repeat down the whole list. On this month the list runs from today for at least the next 14 days, crossing into next month if needed. On any other month it shows that whole month.

**Taps:** a date, or a day heading in the list → Day. An event → Event. A School row → Day for that date with that row open. + → a small menu: **New event · New weekly class · Upload a file.**

### Screen 2: Day (new, the smallest addition)

**Purpose:** everything on one day, in time order, for everyone or one person. This is the "day-wise" view the owner asked for.

**How you get there:** tap a date in the month, a day heading in the list, or a School row.

**Top to bottom** (example: Tue 24 Nov, Everyone):

1. `‹ November` (back to the month).
2. Title `Tue 24 Nov` with small grey `Tomorrow`, and the red **+** (adds an event on this date).
3. People chips. The choice carries over from the Month screen.
4. **Week strip,** the same strip as F-Timetable but seven days: `‹ MON 23 · TUE 24 · WED 25 · THU 26 · FRI 27 · SAT 28 · SUN 29 ›`, with dots under days that have events. Tap a day to switch. Swipe the strip, or use the arrows, to change week. `Today` link when away.
5. **All-day things first:** `Aarav · Science project due` — `School · bring the model`.
6. **Then by time:**
   - `7:00 am` `Aarav · Swimming` — `Club pool` · **Map**
   - `8:00 am` **`Aarav · School`** — `8:00 am – 3:30 pm · 11 periods · PE today` ⌄
   - `8:00 am` **`Aarvi · School`** — `8:00 am – 3:30 pm · 11 periods` ⌄
   - `5:00 pm` `Aarvi · Drawing class` — `online` · **Join**
7. **Bring tomorrow** (only if there is something): `Aarav: white PE kit (PE), science model (project due)`.

**How school periods sit next to family events.** One row per child, in the child's colour, placed at the time school starts. Closed, it reads `School · 8:00 am – 3:30 pm · 11 periods`. Tap it and it opens in place into the period blocks from F-Timetable (blue subjects, orange meals, grey for Assembly and the rest), with `Aarav's timetable ›` at the bottom. Tap again to close.

- With **Everyone** selected, School rows start closed, so 22 periods don't bury the family's events.
- With **one child** selected, that child's School row starts open.
- On a day inside a school holiday: `Aarav · No school` — `Winter break, until 1 Jan`.
- On Sunday, or a day with no saved periods: no School row.
- If a child has no timetable at all: `Aarav · School` — `No timetable yet` · **Upload**. Shown under Today only.

**Moving:** swipe the list left or right for the next or previous day; the strip follows.

### Screen 3: Child page (F-Timetable)

**Purpose:** one child's school week and school dates, and the place to fix or replace the timetable.

**How you get there:** `Aarav's timetable ›` inside an open School row; or the line under the chips when Aarav's chip is selected; later, from Today → Bags for tomorrow, as in F-Parent.

**Top to bottom:**

1. Back link naming where you came from: `‹ Tue 24 Nov` or `‹ Calendar`.
2. `[A] Aarav` `Class 3B` and the switch button `● Aarvi`, as designed.
3. Tabs: **Timetable | School events.**

**Timetable tab:**

4. **Status line** *(addition)*: `Updated today, 4:12 pm · from 3B-timetable.pdf · Same every week`. This is the lasting proof an upload worked.
5. **Week strip** `‹ MON 23 · TUE 24 · WED 25 · THU 26 · FRI 27 · SAT 28 ›` with a red dot under days that have a school event (as designed), and holiday days greyed. Arrows and swipe change the week; `This week` link when away. On a Sunday it opens on the coming Monday.
6. Day line, as designed: `Tuesday, 24 Nov · Tomorrow`.
7. **Period blocks,** tight as in the design (3px apart), no × marks:
   - `8:00` `Assembly` — `8:00 – 8:20`
   - `8:20` `Breakfast` — `8:20 – 8:50`
   - `9:20` `Hindi` — `Ms Sumalatha`
   - `10:20` `Computers` — `Ms Nalini`
   - `11:20` `EVS` — `Ms Pavitraa · bring EVS notebook`
   - `12:30` `Lunch` — `12:30 – 1:00`

   The time is on the left once. The second line is the teacher and what to bring; if there is neither, the time range. Times are 12-hour without leading zeros. Teacher names are shown in normal capitals ("Sumalatha"). On today, the current period carries a black `Now` tag, as in F-Kid.
8. **Tap a block to change it:** a sheet with Name, Starts, Ends (time pickers), Teacher, Bring, kind (Subject · Meal · Other), and "Also change this period on: Mon Tue Wed Thu Fri Sat". Buttons: **Save**, **Delete period** (asks first).
9. Bottom: `+ Add a period` and `Upload a new timetable` (opens Upload, already set to Timetable and Aarav).

**School events tab:** as designed. Date tile, name, note, tag (Event · Holiday · Exam · Due · Meeting). Only school things: events that came from a school calendar upload or a school email, or that are marked "School event" on the event form. A multi-day event is one row: `DEC 24 · Winter break · 24 Dec – 1 Jan · school closed · Holiday`. At the bottom, a button: `Upload the school calendar`.

### Screen 4: Kids' classes (F-Activities)

**Purpose:** the weekly after-school classes, with their links and places.

**How you get there:** `Kids' classes` in the Month header, as designed.

**Top to bottom:** `‹ Calendar` · `Kids' classes` with the red **+** · "Every week, on the family calendar." · **Next up** card (`NEXT · FRI 7:00 AM · Aarav · Swimming · Club pool` · Map) · then per child: `● Aarav` → `Swimming` `In person` · `Every Tue and Fri · 7:00 am` · `Club pool · Papa drops, bring towel` · **Map**. Kids only. Tap a class to change it.

### Screen 5: Event (add / change)

As built, with three small changes: opened from "New weekly class" it is titled **New weekly class**, has "Every week" already on, and shows weekday chips (Mon … Sun) so one class can be on two days; a **School event** switch; and "admin" is gone from "Who it's for".

### Screen 6: Upload (one door for both files, following F-Caught: "Check it, then add")

**How you get there:** + → Upload a file; `Upload a new timetable` on the child page; `Upload the school calendar` on the School events tab.

**Step 1, three questions on one screen:**
- **What is it?** `School calendar` (events, holidays, exams) or `Class timetable` (the periods for each day).
- **Whose is it?** `● Aarav` `● Aarvi` (a timetable needs exactly one child; a calendar can be several, or Whole family).
- **Choose a PDF or photo** → **Read it.**

While reading, the whole screen says: `Buddy is reading 3B-timetable.pdf… this can take a minute or two.`

**Step 2, check:**
- *Calendar:* the tick list as built: `Buddy found 14 · untick anything wrong, tap a row to fix it` → **Add 14 to the calendar.**
- *Timetable:* a yellow header `New timetable for Aarav · not saved yet`, then `Buddy found 64 periods: Mon 11 · Tue 11 · Wed 11 · Thu 11 · Fri 11 · Sat 9`, a day strip to look through each day, and the period blocks (tap to fix). A line: `Saving replaces Aarav's current timetable (62 periods).` Buttons fixed to the bottom of the screen, always visible: **Save timetable** · **Cancel.**

**Step 3, proof:** you land where the result is, with a green message at the top:
- Timetable → Aarav's child page: `Saved. Aarav's timetable now has 64 periods across 6 days.` The status line under the tabs reads `Updated just now · from 3B-timetable.pdf`.
- Calendar → the month of the first new event: `Added 14 events. First: Annual Day rehearsal, Fri 4 Dec.`

---

## 3. Key journeys, step by step

### a) Upload a new school timetable and see that it worked
1. Calendar → **+** → **Upload a file.**
2. Tap **Class timetable**, tap **Aarav**, choose the PDF, tap **Read it.**
3. Wait on "Buddy is reading…".
4. Check screen: "New timetable for Aarav · not saved yet · 64 periods". Tap through Mon–Sat. Fix anything by tapping it.
5. Tap **Save timetable** (always at the bottom).
6. You land on Aarav's page. Green message: "Saved. Aarav's timetable now has 64 periods across 6 days." The line "Updated just now · from 3B-timetable.pdf" stays there for next time.

### b) Check what Aarav has tomorrow
1. Calendar. Under **Tomorrow · Tue 24**, tap **Aarav · School.**
2. The Day screen opens on Tue 24 with Aarav's School row open: all 11 periods, with teacher and "bring" on each.
3. Above and below it, his other things that day (Swimming 7:00 am, Science project due).
4. At the bottom: **Bring tomorrow: white PE kit, science model.**

One tap from the calendar.

### c) Upload the school calendar PDF and review the events
1. Calendar → **+** → **Upload a file.**
2. Tap **School calendar**, tap **Aarav** (and **Aarvi** if it's for both), choose the PDF, **Read it.**
3. "Buddy found 14". Untick the wrong ones; tap a row to fix a date or name.
4. Tap **Add 12 to the calendar.**
5. You land on December (the first new event's month). Green message: "Added 12 events. First: Annual Day rehearsal, Fri 4 Dec." They also appear under Aarav → School events.

### d) Add a weekly class
1. Calendar → **Kids' classes** → **+** (or Calendar → **+** → **New weekly class**).
2. What: "Chess". Who: **Aarav**. Days: **Mon, Wed**. Starts 6:00 pm. Online link: paste it.
3. **Add to calendar.**
4. Back on Kids' classes: `Chess · Online · Every Mon and Wed · 6:00 pm · Link`. It also shows in the month list and Day screen with a **Join** button.

Telling Buddy in chat still works too.

### e) Look at next month
1. Calendar. Swipe the month grid left, or tap **December ›** under the grid.
2. The title becomes "December"; the list shows all of December.
3. Tap **Today** under the grid to come back.

### f) Change one wrong period
1. Calendar → tap the **Aarav** chip → **Aarav · Class 3B · Timetable and school events ›.**
2. Tap the day in the strip (say WED), then tap the wrong block ("Dan").
3. Change the name to "Dance". Leave "Also change on" as Wed only, or tick the other days.
4. **Save.** The block updates, and a short message says "Saved".

---

## 4. Build list, in order

Each step can ship by itself. Steps 1–4 fix the owner's complaint; 5–8 join the screens up; 9–12 are polish.

| # | What to change | File |
|---|---|---|
| 1 | **Saved message after a timetable upload.** After Save, scroll to the top and show a green "Saved. Aarav's timetable now has 64 periods across 6 days." Show the review box and errors where the user is (fixed to the bottom of the screen), not under the strip. | `app/src/app/(tabs)/calendar/timetable.tsx`; new small `app/src/lib/Notice.tsx` |
| 2 | **Remember when a timetable was saved, and from which file.** Store `updated` and `source` with each child's week and return them; show "Updated today, 4:12 pm · from 3B-timetable.pdf". | `bot/timetables.py`, `bot/web_door.py`, `server/src/app.ts`, `app/src/lib/api.ts`, `timetable.tsx` |
| 3 | **Week arrows, swipe and "This week" on the timetable strip.** Replace the fixed `thisWeek()` with a week you can move; on Sunday start on the coming Monday; make today clearly marked. Build it as one shared strip (6 or 7 days, optional dots). | new `app/src/lib/WeekStrip.tsx`, `app/src/lib/dates.ts`, `timetable.tsx` |
| 4 | **Month movement.** Remove the floating arrow row; add the footer line "‹ October · Today · December ›" and swipe on the grid; show the year when it isn't this year; list runs 14 days ahead across the month end; spread a multi-day event's dot over all its days. | `app/src/app/(tabs)/calendar/index.tsx` |
| 5 | **Hide "admin" and put kids first.** Leave out accounts named "admin"; order kids, then grown-ups. Let the chip row run to the screen edge. Remove the red link row; add the one line under the chips when a child is selected. | `app/src/lib/family.ts`, `calendar/index.tsx` |
| 6 | **Period blocks as a shared piece,** matching the design: time once on the left, 12-hour, tight spacing, tidy teacher names, "Now" tag. Remove the × marks. | new `app/src/lib/PeriodBlocks.tsx`, `timetable.tsx` |
| 7 | **The Day screen,** with the week strip, all-day items, timed items, and the School row that opens into periods. Tapping a date or day heading on the month opens it (remove the "picked day" behaviour and the "Show from today" link). Add School rows under Today and Tomorrow in the month list. Add the Map button. | new `app/src/app/(tabs)/calendar/day.tsx`, new `app/src/lib/SchoolRow.tsx`, `calendar/index.tsx` |
| 8 | **One Upload screen for both kinds.** Add "What is it?", move the timetable check-and-save here (with counts per day and the "replaces" line), land on the result with the green message for both kinds. Replace the header "Upload" button with the + menu. Remove the draft mode from the timetable screen. | `calendar/upload.tsx`, `calendar/timetable.tsx`, `calendar/index.tsx` |
| 9 | **Tap a period to change it.** Edit sheet with time pickers, Teacher, Bring, kind, "also change on" days, and Delete with a confirm. Needs a `bring` field on a period. | `timetable.tsx`, `app/src/lib/api.ts`, `bot/timetables.py`, `bot/timetable_grid.py`, `bot/calendar_reader.py` |
| 10 | **Kids' classes to match the design.** Red +, Next up card, kids only, join same-named classes into "Every Mon and Wed". On the event form: "New weekly class" mode with weekday chips. | `calendar/classes.tsx`, `calendar/event.tsx` |
| 11 | **Real school events.** Mark events as school (set by the school-calendar upload; a "School event" switch on the form) and store the tag instead of guessing from the title. School events tab shows only those, with the "Upload the school calendar" button; dots on the timetable strip; "No school" on holidays in the Day screen. Drop "school (unspecified)". | `bot/family_calendar.py`, `bot/calendar_reader.py`, `app/src/lib/api.ts`, `calendar/event.tsx`, `calendar/timetable.tsx`, `calendar/day.tsx` |
| 12 | **Loose ends.** "Bring tomorrow" line on the Day screen; back link names where you came from; open an event by its id instead of searching 200 days either side; store the timetable under the child's id, not name. | `calendar/day.tsx`, `app/src/lib/BackLink.tsx`, `calendar/event.tsx`, `server/src/app.ts`, `bot/timetables.py`, `bot/web_door.py` |

**Later, not in this list:** the Today tab (F-Parent) with "Bags for tomorrow" linking to the child page, School food (F-Food) feeding the Breakfast and Lunch rows, phone notifications, and the kids' iPad app.

## Where this adds to the approved designs

1. The **Day** screen (built from F-Timetable's strip and blocks and F-Calendar's event rows).
2. **Month footer** and **week arrows** for moving through time (pattern from F-Food).
3. The **+ menu** (New event · New weekly class · Upload a file).
4. The **status line** ("Updated … from …") and the green **saved message**.
5. The **one line under the chips** for a selected child.
6. The **edit sheet** for a period, with a **Bring** field.
7. The **Upload** screen's "What is it?" step and the timetable check screen (pattern from F-Caught).
