# Family calendar on your phone

**Goal:** anyone in the family can put a calendar called after the family ("Sharma Family")
on their own phone: iPhone, Google Calendar or Outlook. Events added in Family Buddy show
up there by themselves. It only goes one way: Family Buddy → phone.

## How it works

Family Buddy makes a private calendar link (an `.ics` "subscribed calendar"). The phone's
calendar app checks the link now and then and shows what's in it as its own calendar, with
its own colour and tick box. No Google or Apple sign-in, no API keys.

- iPhone / Mac: one tap on a `webcal://` link, or Settings → Calendar → Accounts → Add Subscribed Calendar.
- Google Calendar: Other calendars → From URL (on a computer).
- Outlook: Add calendar → Subscribe from web.

Google can take several hours to show a change; iPhone checks as often as you set it.

## What's in the calendar

| Event | Shows as |
|---|---|
| Ordinary and school events | Title with who it's for, "Aarav · Swim class", at its time |
| Birthdays, anniversaries | All-day, every year |
| Weekly classes | One repeating event |
| Whole-family events | Just the title |
| Private events | "Busy" at the right time; no title, people or details |
| Places and addresses | Left out unless the admin turns "Show places and addresses" on (for everyone) |
| Notes, class links | Left out unless the admin turns "Show notes and class links" on (for everyone) |
| Time window | Last 3 months to the next 12 months (repeating events always) |
| Time zone | The family's, from the admin's phone (as Buddy's clock already does) |

Calendar name: the family name ("Sharma Family"); "Family" when none is set.

## Keeping the link safe

Google and Outlook can't send a password for a subscribed calendar, so the link itself is the
key. So:

1. **One link per person**, all to the same family calendar. Cancel one, the rest keep working.
2. **Can't be guessed:** 32 random bytes. Links use https (`webcals://` for Apple, the https
   address for Google), so they're never sent in the clear. Wrong links are slowed down per
   address (20 in 15 minutes) and overall (200), but a real link is always answered, so guessing
   can't block the family's calendar.
3. **Never logged by Family Buddy:** the server doesn't write request addresses to its log.
   The hosting's own request logs (Railway's) can, so those stay with the admin.
4. **You can see it being used:** each link shows the calendar app that last checked it and when.
5. **Cancel and replace:** each person can replace their own link; the admin can cancel anyone's.
6. **A nudge** (best effort) to the admin and the link's owner if a link is suddenly used by a
   different calendar app, or far more often than a calendar app would.
7. **Details off by default**, so a leaked link shows only titles and times.
8. Removing someone from the family removes their link.

What we can't undo: a cancelled link stops updating, but whoever had it keeps the events
already copied to their calendar.

## The pieces

**bot/**: `GET /calendar/all` gives every saved event as saved (repeats not spread out), so the
server can write one repeating event instead of hundreds.

**server/**
- `src/ics.ts`: turns events into the calendar file (repeats, all-day, "Busy", time zone,
  stable event ids so phones update instead of duplicating, long lines folded).
- `calendar_links` table: one link per grown-up, with when it was last used, by which app,
  and how often.
- `GET /cal/<code>.ics`: the calendar itself. No sign-in; the code is the key.
- `GET /api/calendar-link`, `POST /api/calendar-link` (make or replace mine),
  `POST /api/calendar-link/remove` (turn mine off).
- Admin: `GET /api/calendar-links`, `POST /api/calendar-links/:userId/remove`,
  `GET`/`PUT /api/calendar-feed` (`places` and `notes`, each on or off).

**app/**: a "See this on your phone's calendar" card on the Calendar tab, opening a
"Phone calendar" screen: get my link, buttons for iPhone / Google / Outlook with short steps,
Copy link, Replace link, and for the admin the list of everyone's links with Cancel, and the
"Show places and addresses" and "Show notes and class links" switches.

**Docs:** README section; it needs the server reachable from the internet (Railway is; a
home-only setup isn't).

## Release

New feature, nothing for anyone to do: minor version bump once merged into `main`.

## Later, maybe

- Separate "School" calendar people can hide.
- "Only my events" option on a person's link.
- Two-way sync with Google (needs Google sign-in and app review).
