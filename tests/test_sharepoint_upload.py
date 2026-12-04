"""Group IT workbook upload to one isolated SharePoint folder."""

from __future__ import annotations

from pathlib import Path
from urllib.parse import unquote, urlsplit

import pytest

from grit.daily.sharepoint_upload import (
    DEFAULT_FOLDER,
    GroupItSharePoint,
    SharePointUploadError,
    upload_export,
)
from grit.pool import Pool
from grit.review.graph import GraphError


class FakeGraphTransport:
    def __init__(self, *, fail_upload: bool = False) -> None:
        self.fail_upload = fail_upload
        self.folders: set[str] = set()
        self.uploads: dict[str, bytes] = {}
        self.calls: list[tuple[str, str]] = []

    @staticmethod
    def _path(url: str) -> str:
        return unquote(urlsplit(url).path)

    def __call__(self, method, url, *, headers, json=None, data=None, timeout=30):
        path = self._path(url)
        self.calls.append((method, path))
        if method == "GET" and path.startswith("/v1.0/sites/stengg.sharepoint.com:/sites/AnalyticsSystem2"):
            return 200, {"id": "site-1", "displayName": "Analytics System 2"}, {}
        if method == "GET" and path.endswith("/sites/site-1/drives"):
            return 200, {"value": [{"id": "drive-1", "name": "Documents", "driveType": "documentLibrary"}]}, {}
        if method == "GET" and path.endswith("/drives/drive-1"):
            return 200, {"id": "drive-1", "name": "Documents", "driveType": "documentLibrary"}, {}
        if method == "GET" and "/root:/" in path:
            remote = path.split("/root:/", 1)[1]
            if "?" in remote:
                remote = remote.split("?", 1)[0]
            if remote in self.folders:
                return 200, self._folder(remote), {}
            if remote in self.uploads:
                return 200, self._file(remote, self.uploads[remote]), {}
            return 404, None, {}
        if method == "POST" and path.endswith("/children"):
            parent = ""
            if "/root:/" in path:
                parent = path.split("/root:/", 1)[1].split(":/children", 1)[0].rstrip("/")
            remote = f"{parent}/{json['name']}".strip("/")
            self.folders.add(remote)
            return 201, self._folder(remote), {}
        if method == "PUT" and path.endswith(":/content"):
            remote = path.split("/root:/", 1)[1].removesuffix(":/content")
            if self.fail_upload:
                return 403, {"error": {"code": "accessDenied"}}, {}
            content = bytes(data or b"")
            self.uploads[remote] = content
            return 201, self._file(remote, content), {}
        raise AssertionError(f"Unexpected Graph call: {method} {path}")

    @staticmethod
    def _folder(remote: str) -> dict:
        return {
            "id": "folder-" + remote.replace("/", "-"),
            "name": remote.rsplit("/", 1)[-1],
            "webUrl": f"https://stengg.sharepoint.com/{remote}",
            "eTag": "folder-etag",
        }

    @staticmethod
    def _file(remote: str, content: bytes) -> dict:
        return {
            "id": "item-1",
            "name": remote.rsplit("/", 1)[-1],
            "size": len(content),
            "webUrl": f"https://stengg.sharepoint.com/{remote}",
            "eTag": "file-etag",
        }


def _env() -> dict[str, str]:
    return {
        "GIT_GRIT_TENANT_ID": "tenant",
        "GIT_GRIT_CLIENT_ID": "client",
        "GIT_GRIT_CLIENT_SECRET": "not-a-real-secret",
        "GIT_GRIT_SITE_URL": "https://stengg.sharepoint.com/sites/AnalyticsSystem2",
        "GIT_GRIT_DOCUMENT_LIBRARY": "Documents",
        "GIT_GRIT_OUTBOUND_FOLDER": DEFAULT_FOLDER,
        "GIT_GRIT_TIMEOUT_SECONDS": "30",
    }


def _client(transport: FakeGraphTransport) -> GroupItSharePoint:
    return GroupItSharePoint.from_env(
        _env(),
        token_getter=lambda _settings: "fake-token",
        transport=transport,
    )


def _seed_export(pool: Pool, workbook: Path) -> dict:
    run_id = "2026-12-04-ste-daily"
    pool.start_run(run_id, run_date="2026-12-04", pack="ste", kind="DAILY")
    pool.finish_run(run_id)
    export_id = "2026-12-04-group-it-sharepoint"
    pool.insert(
        "sharepoint_exports",
        {
            "export_id": export_id,
            "run_id": run_id,
            "pack": "ste+urs+urs-tw",
            "export_date": "2026-12-04",
            "signal_ids_json": [],
            "path": str(workbook),
            "content_hash": "canonical-content-hash",
            "created_at": "2026-12-04T00:00:00Z",
        },
    )
    return {
        "export_id": export_id,
        "path": str(workbook),
        "content_hash": "canonical-content-hash",
        "date": "2026-12-04",
    }


def test_upload_creates_only_the_dedicated_folder_and_is_idempotent(tmp_path) -> None:
    pool = Pool(tmp_path / "grit.sqlite")
    workbook = tmp_path / "GIT_GRIT_Pending_Summary_20261204.xlsx"
    workbook.write_bytes(b"workbook-content")
    export = _seed_export(pool, workbook)
    transport = FakeGraphTransport()
    client = _client(transport)

    first = upload_export(pool, export, client)
    second = upload_export(pool, export, client)
    target = f"{DEFAULT_FOLDER}/{workbook.name}"
    transport.uploads.pop(target)
    third = upload_export(pool, export, client)

    assert target in transport.uploads
    assert all(path == DEFAULT_FOLDER or path.startswith(DEFAULT_FOLDER + "/") for path in transport.uploads)
    assert sum(method == "PUT" for method, _path in transport.calls) == 2
    assert first["status"] == "DONE" and first["reused"] is False
    assert second["status"] == "DONE" and second["reused"] is True
    assert third["status"] == "DONE" and third["reused"] is False
    assert second["target_path"] == target
    row = pool.one("SELECT * FROM sharepoint_uploads WHERE export_id = ?", (export["export_id"],))
    assert row["status"] == "CONFIRMED"
    assert row["drive_item_id"] == "item-1"
    assert row["local_hash"] and row["etag"] == "file-etag"
    assert "not-a-real-secret" not in str(row)


def test_upload_failure_is_recorded_without_credentials_in_the_error(tmp_path) -> None:
    pool = Pool(tmp_path / "grit.sqlite")
    workbook = tmp_path / "GIT_GRIT_Pending_Summary_20261204.xlsx"
    workbook.write_bytes(b"workbook-content")
    export = _seed_export(pool, workbook)
    client = _client(FakeGraphTransport(fail_upload=True))

    with pytest.raises(GraphError) as caught:
        upload_export(pool, export, client)
    assert "not-a-real-secret" not in str(caught.value)
    row = pool.one("SELECT * FROM sharepoint_uploads WHERE export_id = ?", (export["export_id"],))
    assert row["status"] == "FAILED" and row["error_category"] == "HTTP_403"


def test_configuration_rejects_missing_credentials_and_unsafe_folders() -> None:
    with pytest.raises(SharePointUploadError, match="GIT_GRIT_TENANT_ID"):
        GroupItSharePoint.from_env({})
    with pytest.raises(SharePointUploadError, match="relative SharePoint path"):
        GroupItSharePoint.from_env(_env() | {"GIT_GRIT_OUTBOUND_FOLDER": "/General/GCP"})
