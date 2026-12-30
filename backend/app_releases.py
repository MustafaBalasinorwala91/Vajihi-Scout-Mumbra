"""Public, read-only notification of an explicitly published Android APK.

The operator sets one atomic JSON environment variable after the APK has
been verified. No database mutation, upload or installation takes place here.
"""
import json
import logging
import os
import re
from fastapi import APIRouter, Query
from fastapi.responses import JSONResponse

logger = logging.getLogger(__name__)
CHANNELS = {"production", "push-test"}
VERSION = re.compile(r"(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)")
BUILD_URL = re.compile(
    r"https://expo\.dev/accounts/mustafabalasinorwala/projects/vajihi-scout-mumbra/"
    r"builds/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/?"
)
MAX_ANDROID_VERSION_CODE = 2_100_000_000


def valid_code(value, *, zero=False):
    return type(value) is int and (0 if zero else 1) <= value <= MAX_ANDROID_VERSION_CODE


def parse_release(raw):
    """Return a validated release, None for disabled, or raise ValueError."""
    if not raw or not raw.strip():
        return None
    if len(raw) > 8192:
        raise ValueError("Release configuration is too large")
    data = json.loads(raw)
    if not isinstance(data, dict):
        raise ValueError("Release must be a JSON object")
    version = data.get("version")
    code = data.get("version_code")
    channel = data.get("channel")
    url = data.get("download_url")
    minimum = data.get("min_supported_version_code", 0)
    notes = data.get("release_notes", [])
    announce = data.get("announce_update", False)
    if (
        type(announce) is not bool
        or not isinstance(version, str) or len(version) > 32 or not VERSION.fullmatch(version)
        or not valid_code(code)
        or not isinstance(channel, str) or channel not in CHANNELS
        or not isinstance(url, str) or not BUILD_URL.fullmatch(url)
        or not valid_code(minimum, zero=True) or minimum > code
        or not isinstance(notes, list) or len(notes) > 8
        or any(not isinstance(note, str) or not note.strip() or len(note) > 180 for note in notes)
    ):
        raise ValueError("Invalid version, code, channel, project URL, minimum, notes or announcement flag")
    return {
        "version": version,
        "version_code": code,
        "channel": channel,
        "download_url": url.rstrip("/"),
        "min_supported_version_code": minimum,
        "release_notes": [note.strip() for note in notes],
    }

def announced_production_release(raw):
    """An announcement is an explicit operator opt-in, never a test release."""
    release = parse_release(raw)
    if release and release["channel"] == "production" and json.loads(raw).get("announce_update") is True:
        return release
    return None


def create_app_release_router():
    router = APIRouter()

    @router.get("/app/android-release")
    async def android_release(channel: str = Query(..., max_length=20)):
        headers = {"Cache-Control": "no-store"}
        if channel not in CHANNELS:
            return JSONResponse({"release": None}, headers=headers)
        try:
            release = parse_release(os.getenv("VAJIHI_ANDROID_RELEASE", ""))
        except (ValueError, TypeError):
            # Invalid configuration must never block sign-in or daily work.
            # Do not log raw JSON or expose it in the public API.
            logger.warning("Android release metadata invalid; update checks temporarily unavailable")
            return JSONResponse({"detail": "Update information unavailable"}, status_code=503, headers=headers)
        if release and release["channel"] != channel:
            release = None
        return JSONResponse({"release": release}, headers=headers)

    return router
