"""Persistent, one-way Scout announcements and revision-specific read receipts."""
from datetime import datetime, timezone, date
from hashlib import sha256
import re
import json
from typing import Literal, Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, field_validator
from pymongo.errors import DuplicateKeyError


Category = Literal["Practice", "Duty", "Khidmat", "Event", "General", "Urgent"]


class AnnouncementFields(BaseModel):
    title: str = Field(min_length=1, max_length=120)
    message: str = Field(min_length=1, max_length=5000)
    category: Category = "General"
    event_date: Optional[str] = Field(default=None, max_length=10)
    event_time: Optional[str] = Field(default=None, max_length=5)
    venue: Optional[str] = Field(default=None, max_length=200)
    pinned: bool = False

    @field_validator("title", "message")
    @classmethod
    def nonblank(cls, value):
        value = value.strip()
        if not value:
            raise ValueError("Title and message cannot be blank")
        return value

    @field_validator("event_date", "event_time", "venue", mode="before")
    @classmethod
    def empty_optional(cls, value):
        return value.strip() or None if isinstance(value, str) else value

    @field_validator("event_date")
    @classmethod
    def valid_date(cls, value):
        if value is not None:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
                raise ValueError("Use YYYY-MM-DD for the date")
            date.fromisoformat(value)
        return value

    @field_validator("event_time")
    @classmethod
    def valid_time(cls, value):
        if value is not None and not re.fullmatch(r"(?:[01]\d|2[0-3]):[0-5]\d", value):
            raise ValueError("Use HH:MM in 24-hour format")
        return value


class CreateAnnouncement(AnnouncementFields):
    request_id: str = Field(min_length=12, max_length=100, pattern=r"^[A-Za-z0-9_-]+$")


class EditAnnouncement(AnnouncementFields):
    version: int = Field(ge=1)
    notify_members: bool = True


class ReadAnnouncement(BaseModel):
    revision: int = Field(ge=1)


def utcnow():
    return datetime.now(timezone.utc)


def iso_utc(value):
    if isinstance(value, datetime):
        return value.replace(tzinfo=value.tzinfo or timezone.utc).astimezone(
            timezone.utc
        ).isoformat().replace("+00:00", "Z")
    return value


async def ensure_announcement_indexes(db):
    await db.announcements.create_index(
        [("is_deleted", 1), ("pinned", -1), ("created_at", -1), ("_id", -1)]
    )
    await db.announcement_reads.create_index(
        [("announcement_id", 1), ("revision", 1), ("user_id", 1)], unique=True
    )
    await db.announcement_reads.create_index([("user_id", 1), ("announcement_id", 1)])


def create_announcements_router(db, client, get_current_user, require_admin, queue_notifications):
    router = APIRouter(prefix="/announcements")

    def fields(data):
        return data.model_dump(include=set(AnnouncementFields.model_fields))

    def public(doc, reads):
        return {
            "announcement_id": doc["_id"],
            **{k: doc.get(k) for k in AnnouncementFields.model_fields},
            "author_name": doc["author_name"],
            "created_at": iso_utc(doc["created_at"]),
            "updated_at": iso_utc(doc["updated_at"]),
            "version": doc["version"],
            "revision": doc["revision"],
            "is_read": (doc["_id"], doc["revision"]) in reads,
        }

    async def read_pairs(user_id, ids, session=None):
        rows = await db.announcement_reads.find(
            {"user_id": user_id, "announcement_id": {"$in": ids}},
            {"_id": 0, "announcement_id": 1, "revision": 1},
            session=session,
        ).to_list(None)
        return {(row["announcement_id"], row["revision"]) for row in rows}

    async def get_doc(announcement_id, session=None):
        doc = await db.announcements.find_one(
            {"_id": announcement_id, "is_deleted": False}, session=session
        )
        if not doc:
            raise HTTPException(404, "Announcement not found or removed")
        return doc

    async def queue_notice(doc, updated, session):
        await queue_notifications(
            "Announcement Updated" if updated else "New Announcement",
            f"{doc['category']}: {doc['title']}",
            {},
            session=session,
            announcement_id=doc["_id"],
        )

    @router.get("")
    async def list_announcements(
        limit: int = Query(20, ge=1, le=50),
        offset: int = Query(0, ge=0, le=100000),
        current_user=Depends(get_current_user),
    ):
        docs = await db.announcements.find(
            {"is_deleted": False}
        ).sort([("pinned", -1), ("created_at", -1), ("_id", -1)]).skip(offset).to_list(limit + 1)
        page = docs[:limit]
        reads = await read_pairs(current_user.user_id, [doc["_id"] for doc in page])
        return {"items": [public(doc, reads) for doc in page], "has_more": len(docs) > limit}

    @router.post("", status_code=201)
    async def publish(data: CreateAnnouncement, admin=Depends(require_admin)):
        # Same client request id + admin = same announcement across network retries.
        announcement_id = "ann_" + sha256(
            f"{admin.user_id}:{data.request_id}".encode()
        ).hexdigest()[:32]
        payload = fields(data)
        fingerprint = sha256(
            json.dumps(payload, sort_keys=True, ensure_ascii=False).encode()
        ).hexdigest()

        def validate_existing(doc):
            if doc["create_fingerprint"] != fingerprint:
                raise HTTPException(409, "This publishing request was already used")
            if doc.get("is_deleted"):
                raise HTTPException(409, "This announcement was removed")
            return doc

        async def save(session):
            existing = await db.announcements.find_one({"_id": announcement_id}, session=session)
            if existing:
                return validate_existing(existing)
            now = utcnow()
            doc = {
                "_id": announcement_id, **payload,
                "author_name": admin.name,
                "created_by": admin.user_id,
                "created_at": now, "updated_at": now,
                "revision": 1, "version": 1, "is_deleted": False,
                "create_fingerprint": fingerprint,
            }
            await db.announcements.insert_one(doc, session=session)
            await queue_notice(doc, False, session)
            return doc
        try:
            async with await client.start_session() as session:
                doc = await session.with_transaction(save)
        except DuplicateKeyError:
            existing = await db.announcements.find_one({"_id": announcement_id})
            if not existing:
                raise
            doc = validate_existing(existing)
        return public(doc, await read_pairs(admin.user_id, [announcement_id]))

    @router.get("/{announcement_id}")
    async def detail(announcement_id: str, current_user=Depends(get_current_user)):
        doc = await get_doc(announcement_id)
        return public(doc, await read_pairs(current_user.user_id, [announcement_id]))

    @router.put("/{announcement_id}")
    async def edit(announcement_id: str, data: EditAnnouncement, admin=Depends(require_admin)):
        payload = fields(data)

        async def save(session):
            doc = await get_doc(announcement_id, session)
            if doc["version"] != data.version:
                raise HTTPException(409, "Announcement changed. Reload before editing.")
            changes = {k: v for k, v in payload.items() if doc.get(k) != v}
            if not changes:
                return doc
            content_changed = any(k != "pinned" for k in changes)
            changes.update(
                updated_at=utcnow(), updated_by=admin.user_id,
                version=doc["version"] + 1,
                revision=doc["revision"] + int(content_changed),
            )
            result = await db.announcements.update_one(
                {"_id": announcement_id, "version": data.version, "is_deleted": False},
                {"$set": changes}, session=session,
            )
            if result.modified_count != 1:
                raise HTTPException(409, "Announcement changed. Reload before editing.")
            updated = {**doc, **changes}
            if content_changed and data.notify_members:
                await queue_notice(updated, True, session)
            return updated

        async with await client.start_session() as session:
            updated = await session.with_transaction(save)
        return public(updated, await read_pairs(admin.user_id, [announcement_id]))

    @router.delete("/{announcement_id}")
    async def remove(announcement_id: str, admin=Depends(require_admin)):
        async def save(session):
            await get_doc(announcement_id, session)
            result = await db.announcements.update_one(
                {"_id": announcement_id, "is_deleted": False},
                {"$set": {"is_deleted": True, "deleted_at": utcnow(), "deleted_by": admin.user_id}},
                session=session,
            )
            if not result.modified_count:
                raise HTTPException(409, "Announcement was already removed")
            # Remove stale in-app alerts; an already delivered phone alert cannot be recalled.
            await db.notifications.delete_many({"announcement_id": announcement_id}, session=session)
        async with await client.start_session() as session:
            await session.with_transaction(save)
        return {"message": "Announcement removed"}

    @router.post("/{announcement_id}/read")
    async def mark_read(announcement_id: str, data: ReadAnnouncement, current_user=Depends(get_current_user)):
        doc = await get_doc(announcement_id)
        if doc["revision"] != data.revision:
            raise HTTPException(409, "Announcement was updated. Reopen to read the latest version.")
        query = {
            "announcement_id": announcement_id,
            "user_id": current_user.user_id,
            "revision": data.revision,
        }
        try:
            await db.announcement_reads.update_one(
                query, {"$setOnInsert": {"read_at": utcnow()}}, upsert=True
            )
        except DuplicateKeyError:
            if not await db.announcement_reads.find_one(query):
                raise
        return {"is_read": True}

    @router.get("/{announcement_id}/read-status")
    async def read_status(announcement_id: str, admin=Depends(require_admin)):
        doc = await get_doc(announcement_id)
        members = await db.users.find(
            {"role": "member"}, {"_id": 0, "user_id": 1, "name": 1}
        ).sort("name", 1).to_list(None)
        rows = await db.announcement_reads.find(
            {"announcement_id": announcement_id, "revision": doc["revision"]},
            {"_id": 0, "user_id": 1, "read_at": 1},
        ).to_list(None)
        by_user = {row["user_id"]: row["read_at"] for row in rows}
        read = [
            {**member, "read_at": iso_utc(by_user[member["user_id"]])}
            for member in members if member["user_id"] in by_user
        ]
        unread = [member for member in members if member["user_id"] not in by_user]
        return {
            "revision": doc["revision"], "total": len(members),
            "read": read, "unread": unread,
        }

    return router
