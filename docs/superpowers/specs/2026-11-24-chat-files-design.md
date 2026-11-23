# Files in chat: Buddy sends photos, PDFs, documents and more
## Why
When someone asks Buddy for "a screenshot of the school portal", "my passport scan" or "a spreadsheet of this month's meals", Buddy can't deliver today: app messages are text only, and the screenshot step refuses in the app ("Pictures can't be sent to the app yet"). The family wants the file to arrive in the chat, ready to open or save.
## Goals
Buddy can send a file into an app chat from three sources:

1. **Fetched** — something Buddy gets from the web: a screenshot of the browser page, a file the browser downloads (e.g. a PDF from the school portal), or a photo/video/document at a public web address.
  
2. **Saved papers** — a Family paper (passport, insurance…) already stored on the server.
  
3. **Made by Buddy** — a file Buddy creates: spreadsheet (.xlsx), Word document (.docx), slides (.pptx), PDF, or CSV.
  

In the app, a message from Buddy can carry one file: a picture shows as a picture, a video plays, anything else shows as a card (icon, file name, size) that opens or downloads it.
## Non-goals (for now)
- Buddy **reading** a Family paper to answer questions ("what's my PAN number?"). Raised by the family; parked to discuss later, because it means the paper's contents go to the AI service.
- Buddy **making** videos (slideshows, screen recordings, AI-generated video). Discussed and parked.
  
- More than one file per message (Buddy sends several messages if it needs to).
  
- Sending files to Telegram beyond what already works (the existing Telegram screenshot stays).
  
- Saving a received file into Family papers from the chat (could come later).
  
## Anti-goals (would make this a failure even if it works)
- A kid receiving a Family paper, by any wording or any trick.
  
- The AI model seeing the contents of a Family paper in order to send it.
  
- A file from one person's chat being openable by anyone else in the family (see "Who can open a file").
  
- Buddy fetching a file from a home-network address (the browser's public-sites-only rule holds).
  
- A failed or oversized file silently disappearing: the person is told in the chat.
  
## Approaches considered
- **A. Files travel with the message (chosen).** Buddy puts the file into its outbox next to the reply text; the server, which already collects the outbox every few seconds, copies the file into its own database; the app downloads it from the server. For papers, Buddy only names the paper and the server attaches it. One storage place, files survive Buddy restarts, papers never pass through Buddy. Cost: the database grows with files, hence a size cap.
  
- B. Buddy keeps files on its own disk and the server fetches them on demand. Rejected: files in old chats break whenever Buddy is down or restarting.
  
- C. Buddy uploads straight to the server over a new connection. Rejected: a new direction and a new secret for no gain over A.
  
## How it works (decided)
### Storage and limits
- A new server table holds chat files (message it belongs to, file name, type, size, bytes). Kept in Postgres like papers and photos. A file is deleted with its chat (follows the chat's deletion).
  
- **25 MB per file.** Anything bigger is not sent; Buddy tells the person it was too big.
  
- Allowed kinds: images (png, jpg, webp, gif), video (mp4, webm, mov), PDF, Word (.docx, .doc), Excel (.xlsx, .xls, .csv), PowerPoint (.pptx, .ppt), plain text. The server checks the type from the file's own bytes/extension, not just what Buddy claims.
  
### Buddy's side
- Buddy's outbox gains a file attachment: either the file itself (fetched or made) or a reference to a paper ("paper 12"). Each attachment becomes its own Buddy message with a short caption.
  
- Buddy's outbox files are removed from Buddy's disk once the server has copied them.
  
- **Fetched:** the existing screenshot step works in app chats; a new browser step downloads the file a link or button leads to; a new step fetches a file at a public web address (same public-only check as the browser).
  
- **Papers are linked, not copied (decided by the family).** A chat message that sends a paper points to the paper itself. If the paper is replaced, the chat shows the new version; if it is removed, the chat shows "This paper was removed". Deleting a paper really deletes it, with no forgotten copies left in chats. Opening it from a chat still needs the chat's owner to be a grown-up who may see papers.
  
- **Papers:** Buddy is told the list of papers (title, whose it is, expiry — never the file) so it can pick the right one; it names the paper's number. Kept up to date the same way saved logins are (the server hands Buddy the list whenever it changes).
  
- **Made:** a "make a file" step where the model gives the content in a simple structure (rows for a spreadsheet, headings and paragraphs for a document or PDF, title + bullet points per slide), and Buddy builds the real file with standard Python libraries.
  
### Kids
- Kid-safe steps include sending screenshots, fetched files and made files.
  
- **Papers: never to kids.** Checked twice: Buddy doesn't offer kids the paper step and refuses it for a kid's chat, and the server refuses to attach a paper to any kid's chat.
  
### Who can open a file
- Only the chat's owner, exactly like chat messages today (every chat route checks the owner; the admin can't open other people's chats either). The download link checks this every time.
  
### Where it works (builder's call, noted for review)
- **App chats only.** The new steps (paper, download, fetch, make) are left out in Telegram chats; the existing Telegram screenshot keeps working as it does.
  
- **Only in a live conversation.** Files are sent in reply to someone asking. Scheduled messages (reminders, routines) stay text-only for now, so a file always lands in the chat it was asked in. A weekly "meals spreadsheet" reminder could come later.
  
- A kid's chat is recognised by its id (kid chats start with `kid:`), which the server checks.
  
### The app
- Picture: shown in the bubble, tap to see full size.
  
- Video: plays in the bubble.
  
- Other files: a card with icon, name and size; tap to open/download.
  
- Chat list preview shows "📎 file name" for a file message.
  
## Known gaps (accepted for now)

- **Signed-in downloads follow redirects inside the browser.** When Buddy is signed in to a site,
  the browser downloads the file (so the sign-in comes along) after the link's own address is
  checked, but the browser may follow a redirect Buddy can't see. A redirect into the home
  network could only bring back a picture, PDF or Office file that is really one (the type is
  read from the bytes), and plain text from a signed-in site is refused. The file lands only in
  the family's own chat; the AI model is only told it was sent.
- **Files from a grown-up's signed-in sites are visible to every grown-up** in Me → Files
  (the family's choice that every grown-up sees every file).

## Left to the builder
- Exact table and column names, the outbox format for attachments, the download route names.
  
- Which Python libraries build each file type (must be pure-Python and installable in Buddy's image).
  
- How the paper list reaches Buddy (mirroring the logins sync is suggested).
  
- Caption wording and the "too big / failed" messages, in plain words.
  
- Tests: each source, the kid refusals (both layers), the size cap, the access check on downloads.
