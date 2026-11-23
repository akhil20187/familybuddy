# Design audit: built screens vs the approved "Look F" designs

Date: 23 Nov 2026

## How this was checked

- Read the design files F-Chat, F-Ask, F-Chats, F-Parent, F-Groceries, F-Lists, F-Settings and Logo-Final, and took the colours, sizes and spacing from their inline styles.
- Read the built source under `app/src/`.
- Looked at all five screenshots (chat, lists, groceries, me, sign-in-old-build).
- Not done: I did not run the app or measure anything in a live browser. Findings about what is on screen come from the screenshots and the code. Two things below are marked "needs a live check" for that reason.
- The agreed scope cuts are not flagged. Three things are in the designs, are not built, and are not on the cut list: the "+" new-list button, the mic and attach buttons, and Buddy's action cards with Undo. They are flagged with "confirm if this is a cut".

All paths below are inside `app/src/`. Rating: **must fix** = anyone would see it is not the design; **should fix** = clear difference, smaller; **nice** = polish.

---

## 0. Things shared by every screen

These live in `lib/theme.ts` and `lib/ui.tsx`, so one fix lands everywhere.

| # | Design | Build | Where | Matters |
|---|---|---|---|---|
| 0.1 | Page titles are 34px, weight 800, letter spacing -0.03em (about -1px), line height 1. | 28px, weight 800, spacing -0.6. | `lib/ui.tsx:68` (`title`) | must fix |
| 0.2 | Two reds. `#C8392B` is for filled things (buttons, avatar, logo). `#B8321F` is for red text and links (back link, "Buddy" label, Sign out, Invite, the active tab). | One red, `#C8392B`, for everything. Sign out uses a third, `#8E2618`. | `lib/theme.ts:8-9`: add `redText: "#B8321F"`. Use it in `lib/ui.tsx:78` (`quietText`) and `app/(tabs)/_layout.tsx:17`. | should fix |
| 0.3 | Ordinary text (chat bubbles, list items, settings rows) is weight 400. | The lightest font loaded is 500 (Medium), so all body text is a notch heavier than drawn. | `lib/theme.ts:15` and `app/_layout.tsx:2,27`: load `InterTight_400Regular` and use it for `font.regular`. | should fix |
| 0.4 | Small grey text (subtitles, meta, tips) is `#5F5B53`. `#6B675E` is only for section headings and inactive tabs. | `#6B675E` for all grey text. | `lib/theme.ts:6`: add `meta: "#5F5B53"`. | nice |
| 0.5 | Soft fill for quiet buttons and input pills is `#F3F0E8`. | Colour is not in the theme, and nothing uses it. | `lib/theme.ts`: add `fill: "#F3F0E8"`. | should fix (needed by 2.6, 4.4) |
| 0.6 | Back link: "‹ Lists", 16px, weight 500, `#B8321F`. | 16px, weight 600, `#C8392B`. | `lib/BackLink.tsx:9` and `app/list/[name].tsx:78` (which has its own copy of the back link; it should use `BackLink`). | should fix |
| 0.7 | Rows sit flat on the cream page with a 1px line (`#E8E4DA`) under each. White cards with a 16px radius and border are used only for the profile card, chat tiles and action cards. No shadows anywhere. | Every group of rows is wrapped in a white bordered card (Lists, Groceries, Family, For me). No shadows, which is right. | See 3.3, 4.6, 5.4, 5.7. | must fix (it is the biggest "look" difference after the chat bubbles) |
| 0.8 | Text on red buttons is white `#FFFFFF`, weight 700, 15-16px. | Cream `#FBF9F4`, weight 600, 17px. | `lib/ui.tsx:76` (`mainText`), `lib/ui.tsx:50`. | nice |
| 0.9 | Header starts 54px from the top of the phone (that includes the status bar), 20px side gutters. | 20px side gutters (matches). 20px above the title. | No change needed on web. Check on a real phone. | nice |

---

## 1. Tab bar (`app/(tabs)/_layout.tsx`)

| # | Design | Build | Where | Matters |
|---|---|---|---|---|
| 1.1 | Bar is about 72px tall: 8px above the icon, 22px icon, 3px gap, 12px label, 24px below. | Bar is the library default (about 49px) with no height set. In `lists.jpg` and `me.jpg` the labels "Chat / Lists / Me" are cut off at the bottom. | `_layout.tsx:19`: give `tabBarStyle` a height (about 72, or 48 plus the phone's bottom safe area), `paddingTop: 8`, `paddingBottom: 24`. `_layout.tsx:20`: add `lineHeight: 15` to the label. Needs a live check after the change. | must fix |
| 1.2 | Active tab: `#B8321F`, weight 700. Inactive: `#6B675E`, weight 600. | Active `#C8392B`, weight 600 for both. | `_layout.tsx:17,20` | should fix |
| 1.3 | Icons are thin line drawings, 22px, 2px stroke: a plain speech bubble, a bulleted list, a person (head and shoulders, no ring around it). | Chat icon has three dots in it (`chatbubble-ellipses-outline`). Me icon has a ring round the person (`person-circle-outline`). List icon matches. | `_layout.tsx:24,26`: use `chatbubble-outline` and `person-outline`, and force size 22 at `_layout.tsx:9`. | should fix |
| 1.4 | Label is "Chats" (with an unread count, "Chats · 3"). | "Chat". | `_layout.tsx:24`. With only one chat built, "Chat" is a fair call. Change only if you want the word to match. | nice |
| 1.5 | The tab bar stays visible on Groceries, with Lists lit up. | Groceries is outside the tabs, so the bar disappears (`groceries.jpg`). | Move `app/list/[name].tsx` inside `app/(tabs)/` (as a hidden tab route, or a stack nested under Lists). | must fix |
| 1.6 | n/a | `chat.jpg` shows no tab bar at all, while the code says Chat is a tab and should have one. | Needs a live check: either the screenshot was cropped, or the chat page is taller than the screen and pushes the bar out of view. If it is the second, the cause is in `app/(tabs)/index.tsx:61-116`. | must check |

---

## 2. Chat (`app/(tabs)/index.tsx`) vs F-Chat and F-Ask

The built chat is the private "Me and Buddy" chat, so F-Ask is the closer design; F-Chat gives the general bubble and composer style.

| # | Design | Build | Where | Matters |
|---|---|---|---|---|
| 2.1 | My messages: near-black `#1A1A1A` bubble, white text. | Red `#C8392B` bubble, cream text. | `index.tsx:128` and `lib/theme.ts:10` (`mine`) | must fix |
| 2.2 | Bubble shape: 16px corners with one 4px corner (bottom-right for mine, bottom-left for Buddy). Padding 9px by 12px. Text 15px, weight 400. Widest 78% for mine, 86% for Buddy. 8px between bubbles. | 18px corners with a 6px corner. Padding 10 by 14. Text 16px, weight 500, line height 22. Widest 85% for both. 10px gap. | `index.tsx:127-130`, gap at `index.tsx:70` | should fix |
| 2.3 | Every Buddy message has the name "Buddy" above it: 12px, weight 600, `#B8321F`, 4px in from the left, 2px above the bubble. | No name label. | `index.tsx:81-85` (add the label when `item.sender !== "me"`) | should fix |
| 2.4 | Header for the private chat (F-Ask): "Me and Buddy", 17px bold, with "Private · only you see this" under it in 12px `#5F5B53`. F-Chat's header is white with a line under it and has a 38px rounded tile (12px radius) on the left. The wordmark is not in any chat header; it only sits on Today. | Only the wordmark, on cream. No title, no "private" line. | `index.tsx:62-64` and `121-124`. Suggested: a 38px Doorway tile, then "Me and Buddy" and the private line. Since Today is hidden this is the only place the logo shows, so keeping the icon here makes sense. | should fix |
| 2.5 | Send is a round icon button with an up arrow, no word. F-Chat: 44px circle, black. F-Ask: 40px, red, 10px radius. | A red pill that says "Send". | `index.tsx:106-113`, `138-139`. Use an `arrow-up` icon. Pick the F-Ask red one, as this is the private chat. | must fix |
| 2.6 | Message box: F-Chat is a soft-grey pill (`#F3F0E8`, no border, fully round, padding 12 by 16, 16px text). F-Ask is a white box with a border and 18px radius that holds the send button inside it. Buttons are centred against the box. Placeholder: "Message, or @buddy" (F-Chat) or "Anything else?" (F-Ask). | White box, 1px border, 20px radius. In `chat.jpg` it stands about two lines tall when empty, and Send hangs at the bottom edge rather than centred. Placeholder "Message Buddy". | `index.tsx:133-137`. Set `alignItems: "center"` at `:133`, and check why the empty box is two lines tall (the `multiline` at `:96` on web). "Message Buddy" is fine wording while there is one chat. | should fix |
| 2.7 | The composer bar in F-Chat is white with a line on top (padding 10, 12, 28). | Composer sits on cream with no line. | `index.tsx:133` | nice |
| 2.8 | When Buddy does something, the design shows it as a result, not as chat text: a green chip "✓ Added eggs and bread to Groceries · Undo" (`#E7F2EA`, 12px radius, 14px text), or a white card with a small caps label ("REMINDER FOR YOU"), a bold title, a grey time line, and "Change · Undo" links. | Plain text bubbles: "Done, Asha - milk has been added to the groceries list." No Undo. | `index.tsx:81-85`, and the `Message` type in `lib/api.ts:6` has only text, so the server would need to send what was done. Bigger job. Confirm if this is a cut. | should fix |
| 2.9 | Day labels between messages ("Yesterday", "Today"): centred, 12px, weight 600, `#5F5B53`. A "Load older messages" pill at the top. | Neither. No times shown at all. | `index.tsx:66-87` | should fix (day labels), nice (load older) |
| 2.10 | Attach (+) button, 44px soft-grey circle, and a red mic button. | Neither. | `index.tsx:89-114`. Confirm if this is a cut. | nice |
| 2.11 | No "thinking" state is drawn. | Grey text "Buddy is thinking…". | `index.tsx:86,131`. Reasonable. To fit the look, show it as a Buddy bubble with the "Buddy" label. | nice |
| 2.12 | No empty state is drawn. | "Hi Asha 👋" at 24px plus a helper line. | `index.tsx:72-80`. Reasonable; keep. | none |

---

## 3. Lists (`app/(tabs)/lists.tsx`) vs F-Lists

| # | Design | Build | Where | Matters |
|---|---|---|---|---|
| 3.1 | Header is one row: "Lists" (34px) on the left, a round red "+" button (44px) on the right for a new list. | Title only, 28px. No "+". | `lists.tsx:38-41`. Confirm if "+" is a cut. If it stays out, the tip text (3.6) is right to not mention it. | should fix |
| 3.2 | No big subtitle. Instead a small section heading above the rows: "Everyday · whole family", 14px, weight 600, `#6B675E`. | "Shared with the whole family" at 17px directly under the title. | `lists.tsx:40`: restyle as the 14px/600 section heading. | should fix |
| 3.3 | Rows are flat on cream, at least 50px tall, with a 1px line under each. No card. | One white card with border and 16px radius around all rows. | `lists.tsx:45,72-74` | must fix |
| 3.4 | Row is one line: name on the left (17px, weight 600), summary on the right (14px, `#5F5B53`), then a light chevron (`#8C887E`, normal weight). | Name with the count underneath it. Chevron is 24px, weight 600, darker `#6B675E`. | `lists.tsx:53-57`, `75-77` | must fix |
| 3.5 | Summary wording says what is left to do and who: "6 to buy · Dadi added 2", "3 to fix · geyser first", "8 of 14 done". | "1 thing", "3 things", "Nothing on it". | `lists.tsx:55`. Quick win: "N to buy" for groceries, "N to fix" for repairs, "N to do" otherwise. The "Dadi added 2" part needs the server to send it (`ListSummary` in `lib/api.ts:7` has only name and count). | should fix |
| 3.6 | Tip at the bottom: 14px, `#5F5B53`: 'Need a new list? Tap + or just ask Buddy: "make a packing list for Jaipur, 4 days, kids too".' | 15px, line height 22, `#6B675E`. Wording drops "Tap +" and adds "in Chat, for example". | `lists.tsx:62-65,78` | nice |
| 3.7 | No loading or empty state drawn. | Red spinner while loading; "No lists yet." when empty. | Reasonable; keep. | none |

---

## 4. One list / Groceries (`app/list/[name].tsx`) vs F-Groceries

| # | Design | Build | Where | Matters |
|---|---|---|---|---|
| 4.1 | Top row: "‹ Lists" on the left and "Shared with the whole family" on the right, 13px, `#5F5B53`, same line. | Back link alone; the "Shared…" line sits under the title at 17px. | `[name].tsx:77-86` | should fix |
| 4.2 | Title "Groceries" 34px, with the count beside it in grey: 20px, weight 500, `#6B675E`. | Title 28px. Count is red, 18px, weight 600. | `[name].tsx:82-83,139` | should fix |
| 4.3 | Add box is one white field (border, 12px radius) with the placeholder "Add an item…". Inside it on the right is a small soft-grey button (38px, 9px radius, `#F3F0E8`), the mic. There is no red button. | A field plus a separate red 50px "+" button beside it. Placeholder "Add to groceries". | `[name].tsx:88-102,140-145`. Suggested: put the add button inside the field, styled like the design's small grey button; placeholder "Add an item…". Mic: confirm if this is a cut. | should fix |
| 4.4 | Items are flat rows on cream: 8px above and below, 1px line under each, 12px gap. No card. | White card with border and 16px radius; 13px padding. | `[name].tsx:108,146-148` | must fix |
| 4.5 | Tick box is a 20px square checkbox, red when ticked. | 24px circle with a 2px pale border (`#E8E4DA`), which is faint on white. | `[name].tsx:149`. If you prefer the circle, say so and the design should be updated; right now they differ. | should fix |
| 4.6 | Item text is 16px, weight 400, with the amount in the same style after a comma: "Milk, 2 litres", "Eggs, 12". | Name is weight 600. Amount follows two spaces, smaller and grey (15px). | `[name].tsx:121-124,150-151` | should fix |
| 4.7 | Far right shows who added it, and nothing else: 12px, weight 600. Your own items say "You". | Shows "name · when" in 13px, weight 500, grey. In `groceries.jpg` only "today" shows; no name at all. Your own items would show your name, not "You". | `[name].tsx:127,153`. Drop the date, show the name, and show "You" when it is the signed-in person. Also check why `by` came back empty for Milk (it may have been added before the "who added" fix). | must fix |
| 4.8 | Each person's name is in their own colour (Dadi green `#1E6B3C`, Aarav blue `#2F6DB5`, Riya purple `#8A4FB0`; "You" is grey `#5F5B53`). | All grey. | `[name].tsx:153`. Needs one shared "colour for this person" helper, also used by 5.5. | should fix |
| 4.9 | Tab bar stays on screen, Lists lit. | No tab bar. | See 1.5. | must fix |
| 4.10 | Not drawn. | Tip "Tick something to take it off the list." and a "Due …" line under items that have a date. | `[name].tsx:125,132`. Helpful while the Bought section is not built; keep. | none |
| 4.11 | Not drawn. | Empty list says "Nothing on this list. Add something above, or ask Buddy." Red spinner while loading. | Reasonable; keep. | none |

---

## 5. Me (`app/(tabs)/me.tsx`) vs F-Settings

| # | Design | Build | Where | Matters |
|---|---|---|---|---|
| 5.1 | Title "Me", 34px. | 28px. | See 0.1. | must fix |
| 5.2 | Profile card: white, border, 16px radius, 16px padding. Avatar 60px with a 24px letter in white. Name 20px, weight 800. | Avatar 56px, letter about 23.5px in cream. Name 22px. Otherwise matches. | `me.tsx:55,107,109` | nice |
| 5.3 | Under the name: "Grown-up · Parent · family admin" (14px), then "Signed in with Google" (13px). An "Edit" button on the right (soft grey, 8px radius, 14px, weight 600). | One line: "@asha · Family member". No Edit. | `me.tsx:58`. Suggested: "Grown-up" or "Grown-up · family admin" on line one, "Signed in as @asha" on line two, to keep the two-line shape. Edit: there is nothing to edit yet, so leaving it out is fine. | should fix (wording), nice (Edit) |
| 5.4 | Section headings are sentence case, 13px, weight 600, `#6B675E`: "Family · 6 people". | UPPERCASE, 14px, spaced-out letters: "FAMILY · 2 PEOPLE". | `me.tsx:110`: remove `textTransform` and `letterSpacing`, set 13px. | must fix |
| 5.5 | Family rows are flat on cream with a line under each (10px above and below). Avatar 32px, each person a different colour, white 14px letter. Name 16px, weight 600. Role on the right, 13px grey ("Grown-up"). | Rows inside a white card. Avatar 40px, always red. Role under the name ("Family admin", "Member"). | `me.tsx:64-73,105,108,111` | must fix (card and role position), should fix (colours and size) |
| 5.6 | You are not repeated in the family list; you are the profile card. "6 people" shows 5 rows. | You appear again as "Asha (you)". | `me.tsx:65-69`. Either filter yourself out, or keep it and accept the difference; your call. | nice |
| 5.7 | "+ Invite someone" is a plain red text link under the list: 15px, weight 600, `#B8321F`, left-aligned, 10px above it. No chevron. | A row inside the family card, black text, with a chevron. | `me.tsx:74-78` | should fix |
| 5.8 | Settings rows are flat on cream: 16px, weight 400, 11px above and below, line under each, a grey "›" on the right (16px, normal weight, `#5F5B53`). | Rows in a white card, weight 600, 15px padding, chevron 22px weight 600. In `me.jpg` the long row "What Buddy remembers about our family" wraps to two lines because of the heavier text and card padding. | `me.tsx:18-28,93-97,113-116` | must fix |
| 5.9 | Sign out is its own button at the very bottom: full width, white, 1px border, 12px radius, 14px padding, centred text 16px weight 600 in `#B8321F`. | A left-aligned row inside the "For me" card, in dark red `#8E2618`. | `me.tsx:96`, and `me.tsx:21` (`danger` colour) | must fix |
| 5.10 | "For me" holds: Bigger text, Language, What Buddy remembers. | Holds: What Buddy remembers, Change password, Sign out. | Change password is needed because sign-in uses a password, so adding it is fine. Take Sign out out (5.9). | none |
| 5.11 | No "Buddy / AI model" section. | Admins see a "Buddy" section with "AI model". | `me.tsx:82-89`. An addition, not a mismatch. Style it like the other flat rows. | none |
| 5.12 | 22px between sections, 28px at the bottom. | 22px between sections, 20px at the bottom. | `me.tsx:51` | nice |

---

## 6. Logo and wordmark (`lib/ui.tsx:7-16`) vs Logo-Final

| # | Design | Build | Where | Matters |
|---|---|---|---|---|
| 6.1 | "buddy" is the lighter word: weight 600, grey `#6B675E`, spacing -0.02em. Only the family name is heavy (800) and black. | "buddy" is weight 800 and black, which is the family-name style. | `lib/ui.tsx:13,67` | must fix |
| 6.2 | A red dot sits before "buddy" (between the two words). At 44px type the dot is 12px, with a 10px gap either side. The stacked version, which has "buddy" alone on its line, still keeps the dot in front. | No dot. | `lib/ui.tsx:13`. Even with no family name set, show "• buddy" (dot about 0.27 of the type size) so the name can slot in front later. This is my reading of the rules; confirm. | should fix |
| 6.3 | The Doorway has two small dark eyes (each 3.6% of the icon, at 43% and 57% across, 56% down). They are dropped only at the smallest size (22px). | No eyes at any size. The sign-in logo is a 42px icon and the join logo 37px, which should have them. The chat header icon is 27px, which is borderline. | `lib/ui.tsx:10-12`. Simplest: draw the icon as an SVG using the path in Logo-Final, with eyes when the icon is about 32px or more. | should fix |
| 6.4 | The door stops 20% above the bottom of the red square. | The door stops 10% above the bottom, so it sits lower. | `lib/ui.tsx:65` (`paddingBottom: "10%"` should be 20%) | should fix |
| 6.5 | Icon corner radius 24%, door 40% wide and 52% tall with a fully round top. | Radius 24%, door 40% wide and 54% tall, round top. | Matches. | none |
| 6.6 | n/a | In `sign-in-old-build.jpg` the icon is a plain red square with no door. `chat.jpg` (newer) shows the door. | Looks already fixed. Needs a live check on the current sign-in screen. | must check |

---

## 7. Sign-in, Join, AI model, Notes, Password, Invites

There is no approved design for these screens (the design assumed Google sign-in, and has no sub-pages under Me). So this only checks that they follow the same look.

| # | What to line up | Where | Matters |
|---|---|---|---|
| 7.1 | Titles become 34px automatically with 0.1. "What Buddy remembers" and "Change password" will still fit on one line at 375px wide, but check. | `lib/ui.tsx:68` | follows 0.1 |
| 7.2 | Back link "‹ Me" picks up 0.6 automatically. | `lib/BackLink.tsx:9` | follows 0.6 |
| 7.3 | Notes and the AI choices are in white cards. To match the flat-row look, make them flat rows with lines. The big invite-code card can stay a card (it is a single object, like the profile card). | `notes.tsx:31,43`, `ai.tsx:76,119` | nice |
| 7.4 | Invites "Earlier invites" heading uses the form-label style (15px black). Use the section-heading style (13px, weight 600, `#6B675E`). | `invites.tsx:68` | nice |
| 7.5 | Sign-in and Join show the wordmark; they pick up section 6 fixes. | `sign-in.tsx:32`, `lib/JoinForm.tsx:45` | follows 6 |
| 7.6 | `JoinForm.tsx:50` has the red typed in by hand (`"#C8392B"`) rather than using the theme. | `lib/JoinForm.tsx:50` | nice |

---

## Flow

1. **Getting to a list and back.** Design: Lists tab, tap Groceries, the tab bar stays, "‹ Lists" goes back. Build: the same taps, but the tab bar vanishes on the list, so the only way out is "‹ Lists". Fix 1.5.
2. **Where chat lives.** Design: Today is home; chat opens from Today or from the Chats tab, as a pushed screen (F-Chat) or a sheet that slides up (F-Ask, with "Done" to close). Build: chat is the home tab. With Today and the chats list hidden, this is the right shortcut. The one thing lost is the "Me and Buddy · Private" header that tells you who can see it (2.4).
3. **Seeing what Buddy did.** Design: Buddy's actions come back as a chip or card with Undo (and Change). Build: a sentence in a bubble, no Undo. To undo you must type another message or go to the list (2.8).
4. **Ticking an item.** Design: tick it and it moves to "Bought" (cut for now). Build: tick it and it disappears at once with no way back. Until Bought exists, a short "Undo" after ticking would cover a wrong tap.
5. **Adding to a list.** Design: type and press return (or use the mic). Build: type and press return or the red "+". Same flow; only the look differs (4.3).
6. **Making a new list.** Design: tap "+" on Lists, or ask Buddy. Build: ask Buddy only (3.1).
7. **Inviting someone.** Design: "+ Invite someone" link under the family list. Build: same place, opens the Invites page; looks like a settings row rather than a link (5.7).
8. **Signing out.** Design: one clear button at the bottom of Me. Build: third row in the "For me" card, easy to tap by mistake next to "Change password" (5.9).
9. **Opening a list straight from Chat.** Not in the design, not in the build. After "milk has been added to the groceries list" there is no link to the list. Would come with 2.8.

---

## Top 10 fixes, most important first

1. **Tab bar height.** Labels are cut off. Set the bar to about 72px with 8px above and 24px below (1.1). Then check live why `chat.jpg` shows no bar (1.6).
2. **My chat bubbles black, not red** (`#1A1A1A`, white text), with the 16/4px corners and 15px text (2.1, 2.2).
3. **Take rows out of white cards.** Lists, list items, family and settings rows become flat rows with a line under each (3.3, 4.4, 5.5, 5.8).
4. **Keep the tab bar on the Groceries screen** by moving `list/[name]` inside the tabs (1.5).
5. **Titles to 34px** with tighter spacing, in one place (0.1).
6. **List item rows:** show who added it ("You" for yourself) and drop the date; amount inline as "Milk, 2 litres"; normal weight text; 20px square tick box (4.5, 4.6, 4.7).
7. **Lists rows on one line** with the summary on the right and worded "6 to buy", not "6 things" underneath (3.4, 3.5).
8. **Me screen:** section headings in sentence case at 13px; role on the right of each family row; "+ Invite someone" as a red link; Sign out as its own bordered button at the bottom (5.4, 5.5, 5.7, 5.9).
9. **Wordmark:** "buddy" in grey weight 600 with the red dot before it; add the eyes; lift the door to 20% from the bottom (6.1-6.4).
10. **Chat header and Buddy label:** "Me and Buddy · Private · only you see this" in the header, "Buddy" name above each Buddy bubble, and an up-arrow send button instead of the word "Send" (2.3, 2.4, 2.5).

Close behind: the second red `#B8321F` for red text (0.2), weight-400 body text (0.3), per-person colours (4.8, 5.5), and the tab icons (1.3).

Three things to confirm as cuts or not: the "+" new-list button (3.1), mic and attach buttons (2.10, 4.3), and Buddy's action cards with Undo (2.8).
