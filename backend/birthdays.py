"""Once-a-year birthday notifications using the existing notification outbox."""
import asyncio
import calendar
import logging
import os
from datetime import datetime, timezone

from achievements import IST, adult, parse_birth

logger = logging.getLogger(__name__)


def birthday_notifications_enabled():
    return os.getenv("BIRTHDAY_NOTIFICATIONS_ENABLED", "false").strip().lower() == "true"


def birthday_matches(dob, today):
    if not dob or dob > today:
        return False
    day = 28 if dob.month == 2 and dob.day == 29 and not calendar.isleap(today.year) else dob.day
    return (today.month, today.day) == (dob.month, day)


def birthday_messages(name):
    return (
        "Happy Birthday! 🎂",
        f"Wishing you a very Happy Birthday, {name}! May your day be filled with happiness, good health and blessings. With warm wishes from Vajihi Scout Mumbra.",
        "Birthday Celebration 🎉",
        f"Today is {name}'s birthday! Join us in wishing them a wonderful day. — Vajihi Scout Mumbra",
    )


async def process_birthdays(db, client, queue_notifications, *, now=None):
    current = (now or datetime.now(timezone.utc)).astimezone(IST)
    if current.hour < 9:
        return
    today = current.date()
    # Never replay previous days; only today, in India time.
    candidates = await db.users.find(
        {"role": "member", "birth_date": {"$type": "string"}},
        {"_id": 0, "user_id": 1, "name": 1, "birth_date": 1, "birthday_share": 1},
    ).to_list(None)
    for candidate in candidates:
        uid = candidate.get("user_id")
        name = candidate.get("name")
        if not isinstance(uid, str) or not isinstance(name, str) or not name.strip():
            continue
        if not birthday_matches(parse_birth(candidate.get("birth_date")), today):
            continue
        key = f"birthday:{uid}:{today.year}"
        if await db.birthday_dispatches.find_one({"_id": key}, {"_id": 1}):
            continue

        async def deliver(tx):
            if await db.birthday_dispatches.find_one({"_id": key}, session=tx):
                return
            # Re-read consent and birth date inside transaction.
            member = await db.users.find_one(
                {"user_id": uid, "role": "member"},
                {"_id": 0, "name": 1, "birth_date": 1, "birthday_share": 1}, session=tx,
            )
            if not member or not birthday_matches(parse_birth(member.get("birth_date")), today):
                return
            person = member.get("name")
            if not isinstance(person, str) or not person.strip():
                return
            share = member.get("birthday_share") is True and adult(parse_birth(member.get("birth_date")), today)
            title, private, group_title, group = birthday_messages(person.strip())
            # Ledger and outbox records commit together. The permanent ledger
            # prevents duplicate delivery even after old notifications expire.
            await db.birthday_dispatches.insert_one({
                "_id": key, "user_id": uid, "year": today.year, "shared": share,
                "created_at": datetime.now(timezone.utc),
            }, session=tx)
            await queue_notifications(title, private, {"user_id": uid}, session=tx, notification_kind="birthday")
            if share:
                await queue_notifications(
                    group_title, group,
                    {"user_id": {"$ne": uid}, "role": {"$in": ["member", "admin"]}},
                    session=tx, notification_kind="birthday",
                )
        try:
            async with await client.start_session() as tx:
                await tx.with_transaction(deliver)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("Birthday outbox unavailable (%s); will retry", type(exc).__name__)


async def birthday_worker(db, client, queue_notifications):
    logger.info("Birthday notification worker started")
    while True:
        try:
            if birthday_notifications_enabled():
                await process_birthdays(db, client, queue_notifications)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            logger.warning("Birthday check unavailable (%s)", type(exc).__name__)
        await asyncio.sleep(300)
