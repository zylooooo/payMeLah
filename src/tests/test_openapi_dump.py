import json

from scripts.dump_openapi import main


def test_dump_writes_stable_schema_with_named_operations(tmp_path):
    out = tmp_path / "openapi.json"
    main(str(out))
    text = out.read_text(encoding="utf-8")
    assert text.endswith("\n")
    schema = json.loads(text)
    ops = {op["operationId"] for path in schema["paths"].values() for op in path.values()}
    assert {"get_me", "list_groups", "list_activity"} <= ops
    assert (
        schema["components"]["schemas"]["GroupSummary"]["properties"]["my_net"]["type"] == "string"
    )
    main(str(out))
    assert out.read_text(encoding="utf-8") == text  # deterministic
