"""Read-only, authenticated metadata browser for the configured Scout Drive folder.

No media bytes, Google credentials, access tokens or unrestricted Drive search
are exposed to the app. Files are opened in Google's own viewer.
"""
from contextlib import contextmanager
import json
import logging
import os
import re
from urllib.parse import urlencode, urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query

logger = logging.getLogger(__name__)
DRIVE_API = "https://www.googleapis.com/drive/v3/files"
FOLDER = "application/vnd.google-apps.folder"
SHORTCUT = "application/vnd.google-apps.shortcut"
ID_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,200}\Z")
SCOPE = "https://www.googleapis.com/auth/drive.metadata.readonly"
VIEW_HOSTS = {"drive.google.com", "docs.google.com", "sheets.google.com", "slides.google.com"}


def _valid_id(value):
    return isinstance(value, str) and ID_PATTERN.fullmatch(value) is not None


def _root_id():
    value = os.getenv("VAJIHI_DRIVE_ROOT_FOLDER_ID", "").strip()
    if not _valid_id(value):
        raise HTTPException(503, "Learning Centre is not configured.")
    return value


@contextmanager
def _authorized_session():
    """Load credentials lazily so unconfigured environments still start."""
    try:
        from google.oauth2 import service_account
        from google.auth.transport.requests import AuthorizedSession

        raw = os.getenv("VAJIHI_DRIVE_CREDENTIALS_JSON", "").strip()
        path = os.getenv("VAJIHI_DRIVE_CREDENTIALS_FILE", "").strip()
        if raw:
            credentials = service_account.Credentials.from_service_account_info(
                json.loads(raw), scopes=[SCOPE]
            )
        elif path:
            credentials = service_account.Credentials.from_service_account_file(
                path, scopes=[SCOPE]
            )
        else:
            raise ValueError("Missing Drive credentials")
        session = AuthorizedSession(credentials, refresh_timeout=10)
    except Exception as exc:
        logger.warning("Learning Centre credential setup failed (%s)", type(exc).__name__)
        raise HTTPException(503, "Learning Centre is temporarily unavailable.") from None
    try:
        yield session
    finally:
        session.close()


def _drive_get(session, url, params, *, hide_missing=False):
    try:
        response = session.get(url, params=params, timeout=(5, 15))
    except Exception as exc:
        logger.warning("Learning Centre Drive request failed (%s)", type(exc).__name__)
        raise HTTPException(503, "Unable to connect to Google Drive. Try again.") from None

    if response.status_code in (403, 404) and hide_missing:
        raise HTTPException(404, "Folder not available.")
    if response.status_code != 200:
        # Never forward provider response bodies, tokens or credential details.
        logger.warning("Learning Centre Drive returned HTTP %s", response.status_code)
        raise HTTPException(503, "Unable to load Google Drive materials. Try again.")
    try:
        data = response.json()
        if not isinstance(data, dict):
            raise ValueError("Invalid Drive response")
        return data
    except (ValueError, TypeError):
        raise HTTPException(502, "Unable to read Google Drive response.") from None


def _folder_metadata(session, folder_id):
    data = _drive_get(
        session, f"{DRIVE_API}/{folder_id}",
        {"fields": "id,name,mimeType,parents,trashed", "supportsAllDrives": "true"},
        hide_missing=True,
    )
    if (
        data.get("id") != folder_id
        or data.get("mimeType") != FOLDER
        or data.get("trashed") is True
        or not isinstance(data.get("name"), str)
    ):
        raise HTTPException(404, "Folder not available.")
    return data


def _checked_folder(session, root, requested):
    """Reject arbitrary folder IDs, shortcuts, cycles and out-of-root folders."""
    if not _valid_id(requested):
        raise HTTPException(400, "Invalid folder.")
    current = requested
    requested_metadata = None
    visited = set()
    for _ in range(25):
        if current in visited:
            break
        visited.add(current)
        data = _folder_metadata(session, current)
        if requested_metadata is None:
            requested_metadata = data
        if current == root:
            return requested_metadata
        parents = data.get("parents")
        if not isinstance(parents, list) or len(parents) != 1 or not _valid_id(parents[0]):
            break
        current = parents[0]
    raise HTTPException(404, "Folder not available.")


def _viewer_url(item):
    """Allow only official Google viewer URLs; never proxy media or shortcuts."""
    link = item.get("webViewLink")
    if isinstance(link, str):
        try:
            parsed = urlsplit(link)
            if (
                parsed.scheme == "https"
                and parsed.netloc.lower() in VIEW_HOSTS
                and not parsed.username and not parsed.password
            ):
                return link
        except ValueError:
            pass
    params = {"id": item["id"]}
    key = item.get("resourceKey")
    if _valid_id(key):
        params["resourcekey"] = key
    return "https://drive.google.com/open?" + urlencode(params)


def _type(mime):
    if mime == FOLDER:
        return "folder"
    if mime.startswith("video/"):
        return "video"
    if mime.startswith("audio/"):
        return "audio"
    if mime.startswith("image/"):
        return "image"
    if mime == "application/pdf":
        return "pdf"
    if mime in (
        "application/msword",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.google-apps.document",
    ):
        return "document"
    return "file"


def _entry(item):
    if not isinstance(item, dict) or not _valid_id(item.get("id")):
        return None
    name, mime = item.get("name"), item.get("mimeType")
    if not isinstance(name, str) or not name.strip() or not isinstance(mime, str):
        return None
    if mime == SHORTCUT or item.get("trashed") is True:
        return None
    size = item.get("size")
    return {
        "id": item["id"],
        "name": name,
        "kind": _type(mime),
        "size": size if isinstance(size, str) and size.isdigit() and len(size) <= 20 else None,
        "modified_at": item.get("modifiedTime") if isinstance(item.get("modifiedTime"), str) else None,
        "view_url": None if mime == FOLDER else _viewer_url(item),
    }


def create_learning_router(get_current_user):
    router = APIRouter(prefix="/learning", tags=["Learning Centre"])

    @router.get("/items")
    def list_items(
        folder_id: str | None = Query(None, min_length=1, max_length=200),
        page_token: str | None = Query(None, min_length=1, max_length=4096),
        _current_user=Depends(get_current_user),
    ):
        root = _root_id()
        requested = root if folder_id is None else folder_id
        with _authorized_session() as session:
            folder = _checked_folder(session, root, requested)
            params = {
                "q": (
                    f"'{requested}' in parents and trashed = false"
                    f" and mimeType != '{SHORTCUT}'"
                ),
                "fields": "nextPageToken,files(id,name,mimeType,size,modifiedTime,webViewLink,resourceKey,parents,trashed)",
                "pageSize": 100,
                "orderBy": "name_natural",
                "supportsAllDrives": "true",
                "includeItemsFromAllDrives": "true",
            }
            if page_token:
                params["pageToken"] = page_token
            data = _drive_get(session, DRIVE_API, params)
        files = data.get("files", [])
        if not isinstance(files, list):
            raise HTTPException(502, "Unable to read Google Drive response.")
        entries = []
        seen = set()
        for item in files:
            # Defense in depth: never return an item outside this directory,
            # even if an upstream page token is invalid or mismatched.
            parents = item.get("parents") if isinstance(item, dict) else None
            if not isinstance(parents, list) or requested not in parents:
                continue
            entry = _entry(item)
            if entry and entry["id"] not in seen:
                entries.append(entry)
                seen.add(entry["id"])
        entries.sort(key=lambda item: (item["kind"] != "folder", item["name"].casefold(), item["id"]))
        next_token = data.get("nextPageToken")
        return {
            "folder": {"id": requested, "name": folder["name"], "is_root": requested == root},
            "items": entries,
            "next_page_token": next_token if isinstance(next_token, str) and next_token else None,
        }

    return router
