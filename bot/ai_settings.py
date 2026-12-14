"""The AI model chosen in the family app.

The admin picks the model and pastes its key in the app. The server keeps the key
scrambled and hands it to the bot through the private door. The bot keeps it in
memory only, never on disk: after a restart the server hands it over again.

Until the app has sent anything, the bot uses whatever its .env file says.
"""

import os

# For each choice: the switch value model.py understands, and where the key and model name go.
PROVIDERS = {
    "claude": {"switch": "claude", "key": "ANTHROPIC_API_KEY", "model": "CLAUDE_MODEL"},
    "openai": {"switch": "openai", "key": "OPENAI_API_KEY", "model": "OPENAI_MODEL"},
    "google": {"switch": "google", "key": "GEMINI_API_KEY", "model": "GEMINI_MODEL"},
    "openrouter": {"switch": "openrouter", "key": "OPENROUTER_API_KEY", "model": "OPENROUTER_MODEL"},
    "sarvam": {"switch": "sarvam", "key": "SARVAM_API_KEY", "model": "SARVAM_MODEL"},
    "local": {"switch": "local", "key": None, "model": "LOCAL_MODEL"},
}

# How hard the model thinks before answering, as picked in the app. Empty means the model's own default.
EFFORTS = ("low", "medium", "high")
# Sarvam names its levels differently.
SARVAM_LEVEL = {"low": "low", "medium": "high", "high": "max"}

version = None  # which settings from the server are in use; None until it sends some


def apply(settings):
    """Use the settings the app sent. Raises ValueError for a choice we do not know."""
    global version
    provider = str(settings.get("provider", "")).strip().lower()
    if provider not in PROVIDERS:
        raise ValueError("unknown provider: " + provider)
    where = PROVIDERS[provider]
    os.environ["MODEL_PROVIDER"] = where["switch"]
    key = str(settings.get("key") or "").strip()
    if where["key"] and key:
        os.environ[where["key"]] = key
    model_name = str(settings.get("model") or "").strip()
    if model_name:
        os.environ[where["model"]] = model_name
    else:
        os.environ.pop(where["model"], None)  # back to that model's default
    effort = str(settings.get("effort") or "").strip().lower()
    if effort in EFFORTS:
        os.environ["AI_EFFORT"] = effort
        os.environ["SARVAM_REASONING"] = SARVAM_LEVEL[effort]
    else:
        os.environ.pop("AI_EFFORT", None)
        os.environ.pop("SARVAM_REASONING", None)
    # Reading uploaded files can use Claude even when chat stays on another model.
    if str(settings.get("file_provider") or "").lower() == "claude":
        os.environ["FILE_MODEL_PROVIDER"] = "claude"
        file_key = str(settings.get("file_key") or "").strip()
        if file_key:
            os.environ["ANTHROPIC_API_KEY"] = file_key
    else:
        os.environ["FILE_MODEL_PROVIDER"] = ""
    version = str(settings.get("version") or "")
