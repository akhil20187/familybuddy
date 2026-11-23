"""Where Buddy keeps its data files.

On the laptop they sit next to the code, as always. On a server (Railway) the code is
replaced on every deploy, so BUDDY_DATA_DIR points at a separate disk that is kept.
"""

import os

DATA_DIR = os.environ.get("BUDDY_DATA_DIR", "").strip()


def data(name):
    """The path of one data file, such as 'lists.json'."""
    return os.path.join(DATA_DIR, name) if DATA_DIR else name
