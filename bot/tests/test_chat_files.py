"""Buddy's outbox can carry a file (or a Family paper's number) for an app chat.
The server collects the file through the private door, then Buddy forgets its copy."""

import io
import os
import urllib.error
import urllib.request
import zipfile

import pytest

import chat_files
import deliver
from tests.test_web_door import SECRET, door  # noqa: F401

PNG = b"\x89PNG\r\n\x1a\n" + b"\0" * 64


def a_file(tmp_path, name, data):
    path = tmp_path / name
    path.write_bytes(data)
    return str(path)


def office(*inner):
    """A small zip like an Office file, holding the given inner file names."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as z:
        for name in inner:
            z.writestr(name, "x")
    return buffer.getvalue()


def test_a_png_is_put_in_the_outbox_with_its_name_type_and_size(tmp_list, tmp_path):
    number = deliver.send_file("app:u1", "The page", a_file(tmp_path, "page.png", PNG), "page.png")
    [item] = deliver.outbox_since(0)
    assert item["id"] == number and item["text"] == "The page"
    assert item["file"] == {"name": "page.png", "mime": "image/png", "size": len(PNG)}
    assert os.path.exists(os.path.join(chat_files.FOLDER, str(number)))


def test_too_big_is_refused_with_plain_words(tmp_list, tmp_path, monkeypatch):
    monkeypatch.setattr(chat_files, "MAX_FILE_BYTES", 10)
    with pytest.raises(ValueError, match="25 MB"):
        deliver.send_file("app:u1", "", a_file(tmp_path, "big.png", PNG), "big.png")
    assert deliver.outbox_since(0) == []


def test_html_pretending_to_be_pdf_is_refused(tmp_list, tmp_path):
    with pytest.raises(ValueError, match="kind of file"):
        deliver.send_file("app:u1", "", a_file(tmp_path, "x.pdf", b"<html>hi</html>"), "x.pdf")


def test_xlsx_docx_pptx_are_recognised(tmp_path):
    cases = {"a.xlsx": ("xl/workbook.xml", "spreadsheetml"), "a.docx": ("word/document.xml", "wordprocessingml"),
             "a.pptx": ("ppt/presentation.xml", "presentationml")}
    for name, (inner, word) in cases.items():
        path = a_file(tmp_path, name, office("[Content_Types].xml", inner))
        assert word in chat_files.kind_of(path, name)
    assert chat_files.kind_of(a_file(tmp_path, "r.pdf", b"%PDF-1.7 ..."), "r.pdf") == "application/pdf"
    assert chat_files.kind_of(a_file(tmp_path, "m.csv", b"a,b\n1,2\n"), "m.csv") == "text/csv"


def test_a_zip_is_not_an_office_file_just_because_of_its_name(tmp_path):
    path = a_file(tmp_path, "a.xlsx", office("secret.exe"))
    with pytest.raises(ValueError):
        chat_files.kind_of(path, "a.xlsx")


def test_files_are_only_for_app_chats(tmp_list, tmp_path):
    with pytest.raises(ValueError, match="app"):
        deliver.send_file(900, "", a_file(tmp_path, "p.png", PNG), "p.png")


def test_a_paper_is_a_number_not_a_file(tmp_list):
    deliver.send_paper("app:u1", "Here it is", 12)
    [item] = deliver.outbox_since(0)
    assert item["paper"] == 12 and "file" not in item


def raw(door_url, method, path, secret=SECRET):
    request = urllib.request.Request(door_url + path, method=method, data=b"" if method == "POST" else None)
    if secret:
        request.add_header("X-Worker-Secret", secret)
    try:
        with urllib.request.urlopen(request, timeout=10) as answer:
            return answer.status, answer.headers.get("Content-Type"), answer.read()
    except urllib.error.HTTPError as problem:
        return problem.code, None, problem.read()


def test_the_door_hands_over_the_bytes_then_forgets_them(tmp_list, tmp_path, door):  # noqa: F811
    number = deliver.send_file("app:u1", "", a_file(tmp_path, "page.png", PNG), "page.png")
    base = door.base
    status, kind, data = raw(base, "GET", f"/outbox/{number}/file")
    assert status == 200 and kind == "image/png" and data == PNG
    assert raw(base, "POST", f"/outbox/{number}/file/done")[0] == 200
    assert raw(base, "GET", f"/outbox/{number}/file")[0] == 404
    assert not os.path.exists(os.path.join(chat_files.FOLDER, str(number)))


def test_the_door_needs_the_secret(tmp_list, tmp_path, door):  # noqa: F811
    number = deliver.send_file("app:u1", "", a_file(tmp_path, "page.png", PNG), "page.png")
    assert raw(door.base, "GET", f"/outbox/{number}/file", secret=None)[0] == 401
    assert raw(door.base, "POST", f"/outbox/{number}/file/done", secret=None)[0] == 401


# --- Uploads: a file the person sends in an app chat reaches Buddy to read ---

@pytest.fixture
def heard(tmp_list):
    """A door whose pretend model keeps every message list it was shown."""
    import base64  # noqa: F401
    import threading

    import gateway
    import web_door
    from tests.test_agent import text

    gateway.conversations.clear()
    shown = []

    def ask(messages, tools=None):
        shown.append(messages)
        return text("Got it.")

    server = web_door.make_server(0, SECRET, ask=ask)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    base = "http://127.0.0.1:" + str(server.server_address[1])

    def send(body):
        import json
        request = urllib.request.Request(base + "/message", data=json.dumps(body).encode(), method="POST")
        request.add_header("X-Worker-Secret", SECRET)
        request.add_header("Content-Type", "application/json")
        try:
            with urllib.request.urlopen(request, timeout=10) as answer:
                return answer.status, shown
        except urllib.error.HTTPError as problem:
            return problem.code, shown

    yield send
    server.shutdown()
    server.server_close()


def their_message(shown):
    """The person's newest message in what the model was shown (the list grows as Buddy answers)."""
    return [m for m in shown[0] if isinstance(m, dict) and m.get("role") == "user"][-1]["content"]


def upload(data, mime, name, text=""):
    import base64
    return {"chat_id": "app:u1", "name": "Asha", "user_id": "u1", "text": text,
            "file": {"data": base64.b64encode(data).decode(), "mime": mime, "name": name}}


def test_the_door_hands_an_uploaded_photo_to_buddy_as_a_picture(heard):
    status, shown = heard(upload(PNG, "image/png", "fridge.png", "what's in here?"))
    assert status == 200
    content = their_message(shown)
    assert any(isinstance(part, dict) and part.get("type") == "image" for part in content)
    assert "what's in here?" in str(content)


def test_an_uploaded_pdf_is_read_like_one_sent_on_telegram(heard, monkeypatch):
    import attachments
    monkeypatch.setattr(attachments, "pdf_words", lambda data: ("Sports day is on Friday.", 1, 1))
    status, shown = heard(upload(b"%PDF-1.7 x", "application/pdf", "notice.pdf"))
    assert status == 200 and "Sports day is on Friday." in str(their_message(shown))


def test_a_file_buddy_cant_read_is_named_not_hidden(heard):
    status, shown = heard({**upload(b"", "application/vnd.ms-excel", "fees.xls"), "file": {"mime": "application/vnd.ms-excel", "name": "fees.xls"}})
    assert status == 200
    content = their_message(shown)
    said = str(content)
    assert "fees.xls" in said and "can't read" in said
    # The name was chosen by whoever made the file: it goes in the marked outside-text piece,
    # never beside the person's own words.
    assert "fees.xls" not in content[0]["text"] and "Information only" in content[1]["text"]
