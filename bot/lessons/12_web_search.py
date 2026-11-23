"""Web search: see exactly what the model is handed when it searches.

First paste your Firecrawl key into the .env file, after FIRECRAWL_API_KEY=
Then run it with something to look up, in quotes:

    .venv/bin/python lessons/12_web_search.py "distance from Hitech City to Kukatpally"

It sends your words to Firecrawl and prints the text that comes back: a few
results, each with a title, a web address and a short snippet. That text, and
nothing more, is what the model reads when it uses the search_web tool. If the
answer is not in those snippets, the model does not have it.

One search costs 2 Firecrawl credits. This does not call a model, and it changes nothing.
"""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

import websearch

# Everything typed after the file name is the thing to look up.
query = " ".join(sys.argv[1:])
if not query:
    sys.exit('Say what to look up, in quotes. For example: "weather in Hyderabad today"')

found = websearch.search(query)
print(found)
print()
print("(" + str(len(found)) + " characters)")
