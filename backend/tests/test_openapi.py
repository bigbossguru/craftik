import json

from craftik.openapi import schema_json


def test_openapi_has_operations() -> None:
    schema = json.loads(schema_json())
    operation_ids = {op["operationId"] for path in schema["paths"].values() for op in path.values()}
    assert {
        "upload_file",
        "download_file",
        "get_file_meta",
        "delete_file",
        "start_checksum",
        "get_job",
        "job_events",
    } <= operation_ids
