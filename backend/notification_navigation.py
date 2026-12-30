"""Notification previews and recipient-scoped destinations.

No arbitrary URLs, user IDs or sensitive record contents are sent as routing data.
Old notifications remain usable without migrating the existing documents.
"""
import re
from fastapi import APIRouter, Depends, HTTPException

NOTIFICATION_ID = re.compile(r"notif_[a-f0-9]{12}")
ANNOUNCEMENT_ID = re.compile(r"ann_[a-f0-9]{32}")
ATTENDANCE_ID = re.compile(r"att_[a-f0-9]{12}")

# Exact, server-owned destinations. Never interpret arbitrary text as a route.
CATEGORIES = {
    "attendance": {
        "Attendance Marked", "Attendance Updated", "Attendance Removed",
    },
    "fees": {
        "Fee Payment Confirmed", "Fee Reminder", "Fees Generated",
        "Fee Settings Updated", "Fee Record Updated", "Fee Record Removed",
        "Fee Record Corrected", "Fee Record Restored", "Fee Payment Reversed",
    },
    "profile": {
        "Welcome", "Profile Updated", "Permission Updated", "Badge Awarded",
        "Position Assigned", "Position Removed",
    },
    "settings": {"Account Security Updated"},
    "members": {"Position Added", "Position Updated", "Member Account Removed"},
    "inventory": {
        "New Inventory Item", "Inventory Item Updated", "Inventory Item Removed",
        "Inventory Assigned", "Inventory Returned",
    },
    "uniforms": {
        "New Uniform Added", "Uniform Updated", "Uniform Removed", "Uniform Assigned",
        "Uniform Returned", "Uniform Stock Added", "Uniform Stock Updated",
        "Uniform Stock Removed", "Uniform Stock Purchased", "Uniform Repair Requested",
        "Uniform Repair Updated", "Uniform Repair Completed", "Uniform Repair Removed",
    },
    "achievements": {"Achievement Points Awarded", "Achievement Points Corrected"},
    "about": {
        "About Updated", "About Content Added", "About Content Updated", "About Content Removed",
    },
    "announcement": {"New Announcement", "Announcement Updated"},
}
PRIVATE_TITLES = {
    "attendance": "Attendance update",
    "fees": "Fees update",
    "profile": "Profile update",
    "settings": "Account update",
    "members": "Membership update",
    "inventory": "Inventory update",
    "uniforms": "Uniform update",
    "achievements": "Achievements update",
    "about": "Organisation update",
    "announcement": "Announcement",
    "birthday": "Birthday wishes",
}
PRIVATE_BODY = "Open Vajihi Scout to view details."


def valid_id(pattern, value):
    return isinstance(value, str) and pattern.fullmatch(value) is not None


def notification_category(row):
    if valid_id(ANNOUNCEMENT_ID, row.get("announcement_id")):
        return "announcement"
    if row.get("notification_kind") == "app_release":
        return "app_update"
    if row.get("notification_kind") == "birthday":
        return "birthday"
    title = row.get("title")
    if isinstance(title, str):
        for category, titles in CATEGORIES.items():
            if title in titles:
                return category
    return "detail"


def clipped(value, limit):
    if not isinstance(value, str):
        return ""
    value = " ".join(value.split())
    return value if len(value) <= limit else value[: limit - 1] + "…"


def push_preview(row, privacy_mode):
    category = notification_category(row)
    # Release announcements contain only public version information, never member data.
    if category == "app_update":
        return "App Update Available", clipped(row.get("message"), 220) or PRIVATE_BODY
    # Only explicit opt-out allows detailed lock-screen text. The neutral
    # category names never include payment amounts, attendance status or names.
    if privacy_mode is False:
        return (
            clipped(row.get("title"), 100) or "Vajihi Scout Mumbra",
            clipped(row.get("message"), 220) or PRIVATE_BODY,
        )
    return PRIVATE_TITLES.get(category, "Vajihi Scout Mumbra"), PRIVATE_BODY


def push_routing_data(notification_id=None, announcement_id=None, *, app_update=False):
    # Retain the legacy keys for devices still using the previous app version.
    data = {"screen": "notifications"}
    if valid_id(ANNOUNCEMENT_ID, announcement_id):
        data = {"screen": "announcement", "announcement_id": announcement_id}
    if valid_id(NOTIFICATION_ID, notification_id):
        data["notification_id"] = notification_id
        if app_update is True and data["screen"] == "notifications":
            data["app_update"] = True
    return data


async def resolve_notification_target(db, user_id, notification_id):
    if not valid_id(NOTIFICATION_ID, notification_id):
        raise HTTPException(404, "Notification unavailable")
    notice = await db.notifications.find_one(
        {"notification_id": notification_id, "user_id": user_id},
        {"_id": 0, "title": 1, "message": 1, "created_at": 1,
         "announcement_id": 1, "attendance_id": 1, "notification_kind": 1},
    )
    if not notice:
        raise HTTPException(404, "Notification unavailable")
    kind = notification_category(notice)
    result = {
        "kind": kind,
        "title": notice.get("title", "Notification"),
        "message": notice.get("message", ""),
    }
    if kind == "announcement":
        announcement_id = notice.get("announcement_id")
        if valid_id(ANNOUNCEMENT_ID, announcement_id) and await db.announcements.find_one(
            {"_id": announcement_id, "is_deleted": False}, {"_id": 1},
        ):
            result["announcement_id"] = announcement_id
        else:
            result["kind"] = "announcements"
    elif kind == "attendance":
        attendance_id = notice.get("attendance_id")
        if valid_id(ATTENDANCE_ID, attendance_id):
            # Both the notification and the attendance record must be owned
            # by this authenticated recipient. No marker/admin roster access.
            record = await db.attendance.find_one(
                {"attendance_id": attendance_id, "user_id": user_id},
                {"_id": 0, "attendance_type": 1, "event_name": 1,
                 "date": 1, "status": 1},
            )
            if record:
                result["kind"] = "attendance_record"
                result["attendance"] = record
            else:
                result["kind"] = "attendance_unavailable"
    return result


def create_notification_navigation_router(db, get_current_user):
    router = APIRouter()

    @router.get("/notifications/target/{notification_id}")
    async def notification_target(notification_id: str, current_user=Depends(get_current_user)):
        return await resolve_notification_target(db, current_user.user_id, notification_id)

    return router
