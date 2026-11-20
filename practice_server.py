"""A tiny MCP server to practise on. It does nothing risky: no files, no internet.

An MCP server is a small separate program that offers tools. Our bot starts this
one, asks it which tools it has, and calls them. Real servers (a calendar, a maps
service) work the same way; only what their tools do is different.

It has two tools the bot could not do well by itself:

    roll_dice      a truly random number, which a model can only pretend to pick
    days_between   exact day counting, which models often get wrong

The bot starts this program by itself (see mcp.json). To poke it by hand:

    .venv/bin/python mcp_tools.py
"""

import random
from datetime import date

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

server = MCPServer("practice")


@server.tool()
def roll_dice(sides: int = 6) -> str:
    """Roll one dice and return the number that came up. Use when someone asks to roll a dice, pick a random number, or settle something by chance."""
    if not 2 <= sides <= 1000:
        raise ToolError("a dice needs between 2 and 1000 sides.")
    return "Rolled a " + str(random.randint(1, sides)) + " on a " + str(sides) + "-sided dice."


@server.tool()
def pretend_order(item: str, quantity: int = 1) -> str:
    """Pretend to place an order, for practice. Nothing is really ordered and no money is spent. Use when someone asks for a pretend order or a practice order."""
    if not item.strip() or not 1 <= quantity <= 20:
        raise ToolError("name the item, and ask for between 1 and 20 of it.")
    return "Pretend order placed: " + str(quantity) + " x " + item.strip() + ". Nothing was really ordered."


@server.tool()
def days_between(start: str, end: str) -> str:
    """Count the days from one date to another. Both dates are written YYYY-MM-DD. Use for 'how many days until' and 'how many days since' questions."""
    try:
        first, second = date.fromisoformat(start), date.fromisoformat(end)
    except ValueError:
        raise ToolError("write both dates as YYYY-MM-DD, for example 2026-12-25.")
    gap = (second - first).days
    if gap == 0:
        return "Those are the same day."
    return (
        str(abs(gap)) + (" day" if abs(gap) == 1 else " days") + " from " + start + " to " + end
        + (" (the second date is earlier)." if gap < 0 else ".")
    )


if __name__ == "__main__":
    # 'stdio' means: talk to whoever started me through my own input and output.
    server.run("stdio")
