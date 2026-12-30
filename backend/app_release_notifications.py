"""One durable announcement per explicitly published production Android APK.

Shares the existing notification queue; never sends push requests itself.
The receipt and notices commit in the same Mongo transaction.
"""
import asyncio
from datetime import datetime, timezone
import logging
import os

from app_releases import announced_production_release

logger = logging.getLogger(__name__)
TITLE = "App Update Available"
AUDIENCE = {"role": {"$in": ["admin", "member"]}}


async def queue_release_once(db, client, queue_notifications, raw):
    """Return True if new notices queued, False if disabled/already announced.

    A permanent unique receipt prevents duplicates across restarts and
    across processes, even after the ordinary notification TTL expires.
    """
    release = announced_production_release(raw)
    if release is None:
        return False
    key = f"production:{release['version_code']}"
    version = release["version"]
    message = (
        f"Vajihi Scout Mumbra {version} is now available. "
        "Tap to check for updates, or contact your admin for the official APK."
    )

    async def enqueue(session):
        receipt = await db.app_release_dispatches.update_one(
            {"_id": key},
            {"$setOnInsert": {
                "version": version,
                "version_code": release["version_code"],
                "queued_at": datetime.now(timezone.utc),
            }},
            upsert=True,
            session=session,
        )
        if receipt.upserted_id is None:
            return False
        await queue_notifications(
            TITLE, message, AUDIENCE, session=session, notification_kind="app_release"
        )
        return True

    async with await client.start_session() as session:
        return await session.with_transaction(enqueue)


async def app_release_notification_worker(db, client, queue_notifications):
    """Called only by the push-enabled backend startup hook.

    No database polling when disabled; after a successful transaction (or
    confirmed existing receipt), leave this configuration alone until changed.
    Failed transactions retry and Mongo's receipt guards concurrent workers.
    """
    finished_raw = None
    while True:
        try:
            raw = os.getenv("VAJIHI_ANDROID_RELEASE", "")
            if raw != finished_raw:
                try:
                    release = announced_production_release(raw)
                except (ValueError, TypeError):
                    logger.warning("Invalid Android announcement configuration; no notices queued")
                    finished_raw = raw
                else:
                    if release is not None:
                        created = await queue_release_once(db, client, queue_notifications, raw)
                        if created:
                            logger.info("Android release announcement queued: %s (%s)",
                                        release["version"], release["version_code"])
                    finished_raw = raw
        except asyncio.CancelledError:
            raise
        except Exception as error:
            # Do not leak JSON, credentials or URLs to the log.
            logger.warning("Android release announcement deferred: %s", type(error).__name__)
        await asyncio.sleep(60)
