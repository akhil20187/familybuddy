# About the family: design
## What we are building and why
Buddy already keeps lasting facts about the family (allergies, food, habits) and uses them in every chat. Today those facts sit in one mixed list, grown-ups can only _read_ them in the app, and the only way to fix a wrong one is to tell Buddy in Chat.

We want a section on the Me tab, **About the family**, that shows what Buddy knows about each person, sorted by kind, and lets any grown-up add, change and delete facts. Whatever is in that section is exactly what Buddy uses on its next message.
## Decisions made together
- **Buddy saves new facts straight away.** No approval step. Grown-ups fix or delete wrong ones in the app afterwards.
  
- **Every grown-up sees and edits everything**, health facts included.
  
- **Kids see none of it**, same as today. Buddy still doesn't get the facts while a kid is chatting.
  
- **Approach B: a structured file**, `memory.json`, where each fact has a tag that never changes.
  
## Goals
- One card per person, facts grouped by kind: **Health**, **Food**, **Likes and dislikes**, **Other**.
  
- Add, change, delete from the app. Changes reach Buddy on the next message.
  
- Buddy keeps learning in chats, and now says who a fact is about and what kind it is.
  
- Old facts carry over without anyone retyping them.
  
## Not in this piece
- An approval step for Buddy's facts.
  
- Showing kids their own facts.
  
- Stricter privacy for health facts.
  
- A history of every change (only "last changed by Buddy / by a grown-up").
  
- Anything to do with Buddy sending files into chats (another piece of work).
  
## Must not happen (even if everything else works)
- A kid on the family iPad reaching the facts, in the app or through Buddy.
  
- An edit in the app being silently lost because Buddy saved at the same moment.
  
- A web page or email getting a fact saved (today's lock on remember/forget after outside text stays).
  
## Approaches considered
- **A. Labelled lines in the text file** (`Dadi | Health | diabetic`). Stays hand-readable, but the app would find a fact by its exact words, so an edit can miss or hit the wrong fact if Buddy changed it at the same time. Not picked.
  
- **B. Structured file with a tag per fact** (`memory.json`). The app and Buddy point at a fact by its tag, so edits always land on the right fact. You lose hand-editing a text file; the app replaces that. **Picked.**
  
- **C. Facts in the server's database.** Buddy would ask the server before every message: a new way to break, and no other Buddy data lives there. Dropped.
  
## How it works
### The file
`memory.json` in Buddy's data folder (`paths.data`), saved through `store.py` like everything else. A list of facts:

```json
[
  {"id": "f3k9a2", "person": "Dadi", "kind": "health", "text": "Diabetic, avoids sugar and white rice.",
   "by": "buddy", "at": "2026-11-24T10:00:00"}
]
```

- `person`: a family member's name, or `"Whole family"`.
  
- `kind`: one of `health`, `food`, `likes`, `other`.
  
- `by`: `buddy` or `grown-up` (who last changed it). `at`: when.
  
- Limits: **80 facts**, **200 letters** each. When full, Buddy is told to replace or remove something, as today.
  
- One lock around read-change-save inside `memory.py`, because the app's door and the chats run side by side.
  
### Moving the old facts over (once)
On first read, if `memory.json` is missing and `memory.md` exists: each old line becomes a fact. A line starting with a short name (up to 3 words) and a colon ("Dadi: …") goes to that person with the name removed from the text; anything else goes to "Whole family". Kind starts as `other`. Then `memory.md` is renamed to `memory.md.old` (kept, not deleted).
### Who counts as a family member
The app's person picker lists: grown-ups with accounts (from the server's user list), plus everyone in Buddy's family list (`people.json`, mostly kids), plus "Whole family". Facts whose person isn't in that list (for example after a rename) still show, under their own name, so nothing disappears; a grown-up can move them by editing.
### What Buddy sees
Each message, the facts are put in front of Buddy as today, now grouped and tagged:

```
Dadi
- [f3k9a2] Health: Diabetic, avoids sugar and white rice.
Aarav
- [a71c0d] Food: Allergic to peanuts.
```

Still marked as facts, not instructions, and still left out for kids.
### Buddy's tools
- `remember(person, kind, text, replaces?)`: `replaces` is now the old fact's tag, not its words.
  
- `forget(id)`.
  
- The same rules as today: save lasting facts only, say what was saved, never from a web page.
  
### The private door (Buddy ↔ server)
- `GET /notes` → `{facts: [...]}` (replaces the plain list).
  
- `POST /notes` → add `{person, kind, text}`.
  
- `POST /notes/<id>/edit` → change `{person?, kind?, text?}`.
  
- `POST /notes/<id>/remove`.
  

Edits from the app are saved with `by: "grown-up"`.
### The server
`/api/notes` (GET, POST), `/api/notes/:id/edit`, `/api/notes/:id/remove`, passed through to the door. **Grown-ups only** (`whoIs`): a kid's iPad session gets "Please sign in."
### The app
- Me tab: the row "What Buddy remembers about our family" becomes **About the family**, moved up next to the family members list.
  
- The screen (replaces `notes.tsx`): one card per person, facts grouped under small kind headings. Tap a fact to edit it (text, person, kind) or delete it. A "+ Add a fact" button opens the same small form.
  
- Under the title: "Buddy adds to this as it learns from chats. Your changes are what Buddy uses."
  
- A small "from Buddy" label on facts Buddy last changed, so grown-ups can spot ones to check.
  

Sketch:

```
About the family
Buddy adds to this as it learns from chats.

┌ Dadi ─────────────────────────┐
│ HEALTH                         │
│ Diabetic, avoids sugar   Buddy │
│ FOOD                           │
│ Loves masala chai              │
└────────────────────────────────┘
┌ Aarav ────────────────────────┐
│ HEALTH                         │
│ Allergic to peanuts            │
└────────────────────────────────┘
          + Add a fact
```
## Checks
- Bot: tests for the new file, the move-over from `memory.md`, the tools with tags, the door routes, and that kids still don't get the facts.
  
- Server: tests that grown-ups can read and edit, and kids and signed-out people can't.
  
- By hand: edit a fact in the app, then ask Buddy in Chat and see the answer use the edit.
  
## Left to the builder
- Exact look of the edit form (follow `logins.tsx` and the Me screen's add-a-child form).
  
- Tag format (short random letters and digits).
