"""Write the API's OpenAPI schema for the web client. Run from src/:
python -m scripts.dump_openapi ../web/openapi.json
"""

import json
import sys
from pathlib import Path

from api.app import create_app


def main(out: str) -> None:
    schema = create_app().openapi()  # works even when /openapi.json is disabled in production
    Path(out).write_text(json.dumps(schema, indent=2, sort_keys=True) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main(sys.argv[1])
