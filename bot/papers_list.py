"""Which Family papers are saved (Me → Family papers), so Buddy can send the right one.

The app's server hands Buddy the list over the private door (PUT /papers) whenever it changes,
and again if Buddy restarts. Only titles, whose paper it is, and expiry dates: never the file.
Buddy sends a paper by its number and the server attaches the paper itself (see deliver.send_paper).
Kept in memory only.
"""

PAPERS = []  # [{"id", "title", "person", "expires"}]
version = None  # which list from the server is in use; None until it sends one


def apply(given):
    """Replace the list with the server's. Raises ValueError for a broken list."""
    global version
    found = []
    for paper in (given or {}).get("papers") or []:
        title = " ".join(str(paper.get("title") or "").split())
        try:
            number = int(paper.get("id"))
        except (TypeError, ValueError):
            number = None
        if not title or number is None:
            raise ValueError("each paper needs a number and a title")
        found.append({"id": number, "title": title, "person": str(paper.get("person") or ""),
                      "expires": paper.get("expires") or None})
    PAPERS[:] = found
    version = (given or {}).get("version")


def find(number_or_title):
    """A paper by its number, or by its exact title (any capitals and spacing). None if no match."""
    wanted = " ".join(str(number_or_title or "").split()).lower()
    for paper in PAPERS:
        if wanted == str(paper["id"]) or wanted == paper["title"].lower():
            return paper
    return None


def describe():
    """One line per paper, for Buddy to pick from."""
    if not PAPERS:
        return "No family papers are saved."
    lines = []
    for p in PAPERS:
        extra = ", ".join(x for x in (p["person"] and "for " + p["person"], p["expires"] and "expires " + p["expires"]) if x)
        lines.append(f"{p['id']}: {p['title']}" + (f" ({extra})" if extra else ""))
    return "\n".join(lines)
