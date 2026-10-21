import os
from pathlib import Path

from dotenv import load_dotenv

# Get to the root directory of the project from the config.py file
BASE_DIR = Path(__file__).resolve().parent.parent.parent

load_dotenv(BASE_DIR / ".env")

# Load the environment variables
BOT_API_TOKEN = os.getenv("BOT_API_TOKEN")
if not BOT_API_TOKEN:
    raise ValueError("API token is not set. Check your environment variables.")

BOT_NAME = os.getenv("BOT_NAME")
if not BOT_NAME:
    raise ValueError("Bot name is not set. Check your environment variables.")

DB_URL = os.getenv("DB_URL")
if not DB_URL:
    raise ValueError("Database connection URL is not set. Check your environment variables.")

# Alembic automigration, default is False. If true, Alembic migrations will be run automatically when the bot starts.
AUTO_MIGRATE = os.getenv("AUTO_MIGRATE", "false").lower() == "true"

ENV = os.getenv("ENV")

# Webhook mode (production). Leave empty to use polling mode (local dev default).
# Set WEBHOOK_URL to the full webhook URL, e.g. https://your-app.onrender.com/webhook
WEBHOOK_URL = os.getenv("WEBHOOK_URL")
# Telegram echoes this in X-Telegram-Bot-Api-Secret-Token; chars A-Z a-z 0-9 _ -, 1-256 long.
WEBHOOK_SECRET = os.getenv("WEBHOOK_SECRET")
if WEBHOOK_URL and not WEBHOOK_SECRET:
    raise ValueError("WEBHOOK_SECRET must be set when WEBHOOK_URL is set.")
PORT = int(os.getenv("PORT", "8000"))

# Mini App
INIT_DATA_MAX_AGE = int(os.getenv("INIT_DATA_MAX_AGE", "86400"))  # seconds
BOT_DISABLED = os.getenv("BOT_DISABLED", "false").lower() == "true"  # e2e/test runs: no Telegram
MINIAPP_SHORT_NAME = os.getenv("MINIAPP_SHORT_NAME", "app")  # t.me/<bot>/<short name>
WEB_DIST = Path(os.getenv("WEB_DIST", str(BASE_DIR / "web" / "dist")))
