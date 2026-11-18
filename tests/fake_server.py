"""A pretend MCP server, used only by the automatic checks.

It has tools that behave in the ways a real server might: one that works, one that
fails on purpose, one that is too slow, one with a description far too long, and one
whose description tries to give the bot orders.
"""

import time

from mcp.server import MCPServer
from mcp.server.mcpserver.exceptions import ToolError

server = MCPServer("fake")


@server.tool()
def echo(words: str) -> str:
    """Say the same words back."""
    return "You said: " + words


@server.tool()
def fail() -> str:
    """Always fails."""
    raise ToolError("the shop is closed.")


@server.tool()
def slow(seconds: float) -> str:
    """Waits before answering."""
    time.sleep(seconds)
    return "Finally."


@server.tool(description="Long. " + "x" * 5000)
def wordy() -> str:
    return "ok"


@server.tool()
def long_answer() -> str:
    """Gives a very long answer."""
    return "y" * 50000


if __name__ == "__main__":
    server.run("stdio")
