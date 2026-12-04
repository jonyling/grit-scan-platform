"""Upload the Group IT workbook to its isolated SharePoint document folder."""

from __future__ import annotations

import hashlib
import os
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path, PurePosixPath
from typing import Any
from urllib.parse import quote, urlsplit

from grit.pool import Pool, utc_now
from grit.review.graph import GraphClient, GraphError, Transport, acquire_token

TENANT_ENV = "GIT_GRIT_TENANT_ID"
CLIENT_ENV = "GIT_GRIT_CLIENT_ID"
SECRET_ENV = "GIT_GRIT_CLIENT_SECRET"
SITE_URL_ENV = "GIT_GRIT_SITE_URL"
LIBRARY_ENV = "GIT_GRIT_DOCUMENT_LIBRARY"
DRIVE_ENV = "GIT_GRIT_DRIVE_ID"
FOLDER_ENV = "GIT_GRIT_OUTBOUND_FOLDER"
TIMEOUT_ENV = "GIT_GRIT_TIMEOUT_SECONDS"

DEFAULT_LIBRARY = "Documents"
DEFAULT_FOLDER = "General/GCP/GRIT-Scan-2-Outbound"
DEFAULT_TIMEOUT = 30
SIMPLE_UPLOAD_MAX = 4 * 1024 * 1024
UPLOAD_CHUNK = 320 * 1024 * 10


class SharePointUploadError(RuntimeError):
    pass


@dataclass(frozen=True)
class GroupItSettings:
    tenant_id: str
    client_id: str
    client_secret: str
    site_url: str
    document_library: str
    drive_id: str | None
    outbound_folder: str
    timeout: int


def group_it_settings(env: Mapping[str, str] | None = None) -> GroupItSettings:
    values = env if env is not None else os.environ
    required = (TENANT_ENV, CLIENT_ENV, SECRET_ENV, SITE_URL_ENV)
    missing = [name for name in required if not str(values.get(name) or "").strip()]
    if missing:
        raise SharePointUploadError("Group IT SharePoint is not configured. Missing: " + ", ".join(missing) + ".")
    raw_timeout = str(values.get(TIMEOUT_ENV) or DEFAULT_TIMEOUT).strip()
    try:
        timeout = int(raw_timeout)
    except ValueError as exc:
        raise SharePointUploadError(f"{TIMEOUT_ENV} must be a positive integer.") from exc
    if timeout <= 0:
        raise SharePointUploadError(f"{TIMEOUT_ENV} must be a positive integer.")
    return GroupItSettings(
        tenant_id=str(values[TENANT_ENV]).strip(),
        client_id=str(values[CLIENT_ENV]).strip(),
        client_secret=str(values[SECRET_ENV]).strip(),
        site_url=str(values[SITE_URL_ENV]).strip(),
        document_library=str(values.get(LIBRARY_ENV) or DEFAULT_LIBRARY).strip(),
        drive_id=str(values.get(DRIVE_ENV) or "").strip() or None,
        outbound_folder=_folder(str(values.get(FOLDER_ENV) or DEFAULT_FOLDER).strip()),
        timeout=timeout,
    )


def _folder(value: str) -> str:
    path = PurePosixPath(value)
    if path.is_absolute() or not path.parts or any(part in {"", ".", ".."} for part in path.parts):
        raise SharePointUploadError("The Group IT outbound folder must be a relative SharePoint path.")
    return "/".join(path.parts)


def _encoded_path(parts: list[str]) -> str:
    return "/".join(quote(part, safe="") for part in parts)


def _site_parts(site_url: str) -> tuple[str, str]:
    parsed = urlsplit(site_url)
    if parsed.scheme != "https" or not parsed.hostname or not parsed.path:
        raise SharePointUploadError(f"{SITE_URL_ENV} must be an HTTPS SharePoint site URL.")
    host = parsed.hostname
    path = parsed.path.rstrip("/")
    if not path.startswith("/sites/"):
        raise SharePointUploadError(f"{SITE_URL_ENV} must name a /sites/ SharePoint site.")
    return host, path


class GroupItSharePoint:
    def __init__(self, graph: GraphClient, settings: GroupItSettings) -> None:
        self.graph = graph
        self.settings = settings
        self.site_id: str | None = None
        self.drive_id: str | None = settings.drive_id

    @classmethod
    def from_env(
        cls,
        env: Mapping[str, str] | None = None,
        *,
        token_getter: Callable[[Mapping[str, str]], str] | None = None,
        transport: Transport | None = None,
        sleep: Callable[[float], None] | None = None,
    ) -> GroupItSharePoint:
        settings = group_it_settings(env)
        token_settings = {
            "GRAPH_TENANT_ID": settings.tenant_id,
            "GRAPH_CLIENT_ID": settings.client_id,
            "GRAPH_CLIENT_SECRET": settings.client_secret,
        }
        token = (token_getter or (lambda values: acquire_token(values, timeout=settings.timeout)))(token_settings)
        graph = GraphClient(
            token,
            transport=transport,
            timeout=settings.timeout,
            **({"sleep": sleep} if sleep is not None else {}),
        )
        return cls(graph, settings)

    def resolve_site(self) -> str:
        if self.site_id:
            return self.site_id
        host, path = _site_parts(self.settings.site_url)
        body = self.graph.call(
            "GET",
            "/sites/" + quote(f"{host}:{path}", safe=":/.") + "?$select=id,displayName,webUrl",
        )
        site_id = str((body or {}).get("id") or "")
        if not site_id:
            raise SharePointUploadError("Graph did not return the Group IT site ID.")
        self.site_id = site_id
        return site_id

    def resolve_drive(self) -> str:
        site_id = quote(self.resolve_site(), safe=",.:")
        if self.drive_id:
            body = self.graph.call("GET", f"/drives/{quote(self.drive_id, safe='')}" + "?$select=id,name,driveType")
            found = str((body or {}).get("id") or "")
            if found != self.drive_id:
                raise SharePointUploadError("The configured Group IT drive ID is not valid.")
            if str((body or {}).get("name") or "").casefold() != self.settings.document_library.casefold():
                raise SharePointUploadError("The configured Group IT drive ID is not the requested document library.")
            return found
        body = self.graph.call("GET", f"/sites/{site_id}/drives?$select=id,name,driveType")
        wanted = self.settings.document_library.casefold()
        matches = [
            str(row["id"])
            for row in (body or {}).get("value") or []
            if str(row.get("name") or "").casefold() == wanted and row.get("id")
        ]
        if len(matches) != 1:
            raise SharePointUploadError(
                f"Expected one SharePoint document library named {self.settings.document_library!r}; found {len(matches)}."
            )
        self.drive_id = matches[0]
        return self.drive_id

    def _item(self, drive_id: str, path_parts: list[str]) -> dict[str, Any]:
        encoded = _encoded_path(path_parts)
        body = self.graph.call("GET", f"/drives/{quote(drive_id, safe='')}/root:/{encoded}?$select=id,name,size,webUrl,eTag,lastModifiedDateTime")
        return dict(body or {})

    def get_item(self, remote_path: str) -> dict[str, Any]:
        return self._item(self.resolve_drive(), list(PurePosixPath(_folder(remote_path)).parts))

    def ensure_folder(self) -> dict[str, Any]:
        drive_id = self.resolve_drive()
        current: list[str] = []
        for segment in self.settings.outbound_folder.split("/"):
            current.append(segment)
            try:
                item = self._item(drive_id, current)
            except GraphError as exc:
                if exc.status != 404:
                    raise
                parent = f"/drives/{quote(drive_id, safe='')}/root"
                if len(current) > 1:
                    parent += f":/{_encoded_path(current[:-1])}:"
                try:
                    body = self.graph.call(
                        "POST",
                        parent + "/children",
                        json={
                            "name": segment,
                            "folder": {},
                            "@microsoft.graph.conflictBehavior": "fail",
                        },
                    )
                    item = dict(body or {})
                except GraphError as exc:
                    if exc.status != 409:
                        raise
                    item = self._item(drive_id, current)
            if "id" not in item:
                raise SharePointUploadError(f"Graph did not confirm SharePoint folder segment {segment!r}.")
        return item

    def preflight(self) -> dict[str, str]:
        site_id = self.resolve_site()
        drive_id = self.resolve_drive()
        folder = self.ensure_folder()
        return {
            "site_id": site_id,
            "drive_id": drive_id,
            "folder_id": str(folder["id"]),
            "folder": self.settings.outbound_folder,
        }

    def _upload_small(self, drive_id: str, remote_path: str, content: bytes) -> dict[str, Any]:
        encoded = _encoded_path(list(PurePosixPath(remote_path).parts))
        return self.graph.call(
            "PUT",
            f"/drives/{quote(drive_id, safe='')}/root:/{encoded}:/content?@microsoft.graph.conflictBehavior=replace",
            data=content,
            headers={"Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"},
            expect=(200, 201),
        ) or {}

    def _upload_large(self, drive_id: str, remote_path: str, content: bytes) -> dict[str, Any]:
        encoded = _encoded_path(list(PurePosixPath(remote_path).parts))
        session = self.graph.call(
            "POST",
            f"/drives/{quote(drive_id, safe='')}/root:/{encoded}:/createUploadSession",
            json={
                "item": {
                    "name": PurePosixPath(remote_path).name,
                    "@microsoft.graph.conflictBehavior": "replace",
                }
            },
        )
        upload_url = str((session or {}).get("uploadUrl") or "")
        if not upload_url:
            raise SharePointUploadError("Graph opened no workbook upload session.")
        result: Any = {}
        for start in range(0, len(content), UPLOAD_CHUNK):
            chunk = content[start : start + UPLOAD_CHUNK]
            end = start + len(chunk) - 1
            result = self.graph.call(
                "PUT",
                upload_url,
                data=chunk,
                auth=False,
                expect=(200, 201, 202),
                headers={
                    "Content-Type": "application/octet-stream",
                    "Content-Length": str(len(chunk)),
                    "Content-Range": f"bytes {start}-{end}/{len(content)}",
                },
            )
        return dict(result or {})

    def upload_workbook(self, workbook: Path) -> dict[str, Any]:
        if not workbook.is_file():
            raise SharePointUploadError(f"Workbook is missing: {workbook}.")
        self.ensure_folder()
        drive_id = self.resolve_drive()
        remote_path = f"{self.settings.outbound_folder}/{workbook.name}"
        content = workbook.read_bytes()
        try:
            result = (
                self._upload_small(drive_id, remote_path, content)
                if len(content) <= SIMPLE_UPLOAD_MAX
                else self._upload_large(drive_id, remote_path, content)
            )
        except GraphError as exc:
            if not exc.uncertain:
                raise
            result = self.get_item(remote_path)
        if not result:
            result = self.get_item(remote_path)
        name = str(result.get("name") or "")
        size = result.get("size")
        item_id = str(result.get("id") or "")
        if name != workbook.name or int(size or -1) != len(content) or not item_id:
            raise SharePointUploadError("Graph did not confirm the uploaded workbook.")
        return result


def _file_hash(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def upload_export(
    pool: Pool,
    export: Mapping[str, Any],
    client: GroupItSharePoint,
) -> dict[str, Any]:
    workbook = Path(str(export["path"]))
    export_id = str(export.get("export_id") or export.get("date") + "-group-it-sharepoint")
    content_hash = str(export["content_hash"])
    local_hash = _file_hash(workbook)
    target_path = f"{client.settings.outbound_folder}/{workbook.name}"
    prior = pool.one("SELECT * FROM sharepoint_uploads WHERE export_id = ?", (export_id,))
    preflight = client.preflight()
    if (
        prior
        and prior["status"] == "CONFIRMED"
        and prior["content_hash"] == content_hash
        and prior["local_hash"] == local_hash
        and prior["target_path"] == target_path
    ):
        try:
            found = client.get_item(target_path)
        except GraphError as exc:
            if exc.status != 404:
                raise
        else:
            if found.get("id") == prior.get("drive_item_id") and int(found.get("size") or -1) == workbook.stat().st_size:
                return {
                    "status": "DONE",
                    "reused": True,
                    "target_path": target_path,
                    "drive_item_id": prior["drive_item_id"],
                    "web_url": prior.get("web_url"),
                    "etag": prior.get("etag"),
                    "size": workbook.stat().st_size,
                    **preflight,
                }
    now = utc_now()
    pending = {
        "export_id": export_id,
        "content_hash": content_hash,
        "local_hash": local_hash,
        "site_id": preflight["site_id"],
        "drive_id": preflight["drive_id"],
        "target_path": target_path,
        "drive_item_id": None,
        "web_url": None,
        "etag": None,
        "size": workbook.stat().st_size,
        "status": "PENDING",
        "error_category": None,
        "created_at": now,
        "confirmed_at": None,
    }
    pool.upsert("sharepoint_uploads", pending, ["export_id"])
    try:
        uploaded = client.upload_workbook(workbook)
    except (GraphError, OSError, SharePointUploadError) as exc:
        category = f"HTTP_{exc.status}" if isinstance(exc, GraphError) and exc.status else type(exc).__name__
        pool.upsert(
            "sharepoint_uploads",
            {**pending, "status": "FAILED", "error_category": category, "created_at": now},
            ["export_id"],
        )
        raise
    confirmed = {
        **pending,
        "drive_item_id": str(uploaded["id"]),
        "web_url": str(uploaded.get("webUrl") or ""),
        "etag": str(uploaded.get("eTag") or ""),
        "status": "CONFIRMED",
        "confirmed_at": utc_now(),
    }
    pool.upsert("sharepoint_uploads", confirmed, ["export_id"])
    return {
        "status": "DONE",
        "reused": False,
        "target_path": target_path,
        "drive_item_id": confirmed["drive_item_id"],
        "web_url": confirmed["web_url"],
        "etag": confirmed["etag"],
        "size": confirmed["size"],
        **preflight,
    }
