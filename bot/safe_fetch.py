"""Get a file from the public web without ever reaching this computer or the home network.

A name like school.example is looked up once; every number address it leads to is checked
(browser.is_home_number), and the connection goes to exactly that checked number. A second
lookup could give a different answer, which is how "DNS rebinding" tricks get past a check
made a moment earlier. The website's name still goes in the request and is still checked
against its certificate, so https stays safe. Every redirect is a new address, checked the same way.
"""

import os
import ssl
from urllib.parse import urljoin, urlsplit

import urllib3

import browser
import chat_files

MOST_HOPS = 5
NOT_PUBLIC = "only public websites can be used, not addresses on this computer or the home network."


def checked_number(host):
    """The one number address to connect to, after checking all of them. Raises ValueError if any is private."""
    if browser.is_private("http://" + (f"[{host}]" if ":" in host else host) + "/"):
        raise ValueError(NOT_PUBLIC)
    try:
        numbers = [host] if _is_number(host) else browser.look_up(host)
    except OSError:
        raise ValueError("that website couldn't be found.")
    if not numbers or any(browser.is_home_number(n) for n in numbers):
        raise ValueError(NOT_PUBLIC)
    return numbers[0]


def _is_number(host):
    try:
        browser.is_home_number(host)
        return True
    except ValueError:
        return False


def connect(number, url):
    """Ask exactly `number` for `url`. Returns a urllib3 answer that has not been read yet."""
    parts = urlsplit(url)
    port = parts.port or (443 if parts.scheme == "https" else 80)
    target = parts.path or "/"
    if parts.query:
        target += "?" + parts.query
    if parts.scheme == "https":
        pool = urllib3.HTTPSConnectionPool(number, port, server_hostname=parts.hostname, assert_hostname=parts.hostname,
                                           cert_reqs=ssl.CERT_REQUIRED, ca_certs=_ca_file(), timeout=60, retries=False)
    else:
        pool = urllib3.HTTPConnectionPool(number, port, timeout=60, retries=False)
    host_header = parts.hostname + (f":{parts.port}" if parts.port else "")
    return pool.urlopen("GET", target, headers={"Host": host_header, "User-Agent": "FamilyBuddy"},
                        redirect=False, preload_content=False)


def _ca_file():
    try:
        import certifi
        return certifi.where()
    except ImportError:
        return None


def fetch_to(url, path):
    """Save the file at a public `url` into `path`. Returns the address it finally came from.

    Raises ValueError in plain words: not public, not found, refused, or over 25 MB.
    """
    url = str(url or "").strip()
    for _ in range(MOST_HOPS):
        parts = urlsplit(url)
        if parts.scheme not in ("http", "https") or not parts.hostname:
            raise ValueError("only web addresses starting https:// can be fetched.")
        if browser.ONLY_SITES:
            raise ValueError("fetching files isn't available while the browser is kept to named sites.")
        number = checked_number(parts.hostname.lower().rstrip("."))
        try:
            answer = connect(number, url)
        except urllib3.exceptions.HTTPError:
            raise ValueError("the website did not answer.")
        try:
            if answer.status in (301, 302, 303, 307, 308):
                url = urljoin(url, answer.headers.get("location", ""))
                continue
            if answer.status != 200:
                raise ValueError("the website answered " + str(answer.status) + ".")
            got = 0
            with open(path, "wb") as f:
                for piece in answer.stream(65536):
                    got += len(piece)
                    if got > chat_files.MAX_FILE_BYTES:
                        raise ValueError(chat_files.TOO_BIG)
                    f.write(piece)
            return url
        except ValueError:
            if os.path.exists(path):
                os.remove(path)
            raise
        finally:
            answer.release_conn()
    raise ValueError("the website sent it on too many times.")
