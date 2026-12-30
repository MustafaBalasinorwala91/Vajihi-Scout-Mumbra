"""Isolated notification tests: no database, credentials or actual push delivery."""
import unittest
from types import SimpleNamespace
from fastapi import FastAPI, HTTPException, Header
from fastapi.testclient import TestClient
from notification_navigation import (
    create_notification_navigation_router, notification_category, push_preview,
    push_routing_data, PRIVATE_BODY,
)

NOTICE = "notif_000000000001"
ATTENDANCE = "att_000000000001"
ANNOUNCEMENT = "ann_" + "a" * 32


class FakeCollection:
    def __init__(self, rows):
        self.rows = rows

    async def find_one(self, query, projection=None):
        for row in self.rows:
            if all(row.get(key) == value for key, value in query.items()):
                return {key: row[key] for key in projection if projection[key] and key in row}
        return None


class PushPreviewTests(unittest.TestCase):
    def test_detailed_attendance(self):
        row = {"title": "Attendance Marked", "message": "Full-Day Practice: present"}
        self.assertEqual(push_preview(row, False), (row["title"], row["message"]))

    def test_private_attendance(self):
        row = {"title": "Attendance Marked", "message": "Full-Day Practice: absent"}
        for privacy in (True, None, "false", 0):
            self.assertEqual(push_preview(row, privacy), ("Attendance update", PRIVATE_BODY))

    def test_private_fees(self):
        row = {"title": "Fee Payment Confirmed", "message": "Payment of Rs. 1000"}
        self.assertEqual(push_preview(row, True), ("Fees update", PRIVATE_BODY))
        self.assertEqual(push_preview(row, False), (row["title"], row["message"]))

    def test_private_birthday(self):
        row = {"title": "Happy Birthday Sample Member", "message": "Name",
               "notification_kind": "birthday"}
        self.assertEqual(push_preview(row, True), ("Birthday wishes", PRIVATE_BODY))
        self.assertEqual(push_preview(row, False), (row["title"], row["message"]))

    def test_profile_detail(self):
        row = {"title": "Profile Updated", "message": "Your profile information was updated successfully"}
        self.assertEqual(push_preview(row, False), (row["title"], row["message"]))
        self.assertEqual(notification_category(row), "profile")

    def test_clip_and_unknown(self):
        title, body = push_preview({"title": "Unknown", "message": "x" * 900}, False)
        self.assertEqual(title, "Unknown")
        self.assertLessEqual(len(body), 220)
        self.assertEqual(push_preview({"title": "Unknown"}, True), ("Vajihi Scout Mumbra", PRIVATE_BODY))

    def test_push_data_no_private_record_data(self):
        self.assertEqual(push_routing_data(NOTICE), {"screen": "notifications", "notification_id": NOTICE})
        self.assertEqual(push_routing_data(NOTICE, ANNOUNCEMENT),
                         {"screen": "announcement", "notification_id": NOTICE, "announcement_id": ANNOUNCEMENT})
        self.assertEqual(push_routing_data("not valid", "https://example.invalid"),
                         {"screen": "notifications"})


class TargetEndpointTests(unittest.TestCase):
    def setUp(self):
        self.notice = {"notification_id": NOTICE, "user_id": "alice", "title": "Attendance Marked",
                       "message": "Your attendance was marked present", "attendance_id": ATTENDANCE}
        self.record = {"attendance_id": ATTENDANCE, "user_id": "alice", "attendance_type": "practice",
                       "event_name": "Full-Day Practice", "date": "2026-12-30", "status": "present",
                       "marked_by": "admin_secret", "session_id": "private_session"}
        self.db = SimpleNamespace(
            notifications=FakeCollection([self.notice]),
            attendance=FakeCollection([self.record]),
            announcements=FakeCollection([{"_id": ANNOUNCEMENT, "is_deleted": False}]),
        )

        async def auth(x_actor: str = Header(default="")):
            if not x_actor:
                raise HTTPException(401)
            return SimpleNamespace(user_id=x_actor)

        app = FastAPI()
        app.include_router(create_notification_navigation_router(self.db, auth))
        self.client = TestClient(app)

    def request(self, actor="alice", notification_id=NOTICE):
        return self.client.get("/notifications/target/" + notification_id, headers={"X-Actor": actor})

    def test_own_attendance_only(self):
        result = self.request()
        self.assertEqual(result.status_code, 200)
        data = result.json()
        self.assertEqual(data["kind"], "attendance_record")
        self.assertEqual(data["attendance"], {"attendance_type": "practice", "event_name": "Full-Day Practice",
                                             "date": "2026-12-30", "status": "present"})
        self.assertNotIn("user_id", data)

    def test_unauthenticated(self):
        self.assertEqual(self.request(actor="").status_code, 401)

    def test_cannot_open_another_members_notification_even_as_admin(self):
        for actor in ("bob", "admin"):
            self.assertEqual(self.request(actor=actor).status_code, 404)

    def test_wrong_owner_of_attendance_record(self):
        self.record["user_id"] = "bob"
        data = self.request().json()
        self.assertEqual(data["kind"], "attendance_unavailable")
        self.assertNotIn("attendance", data)

    def test_deleted_attendance(self):
        self.db.attendance.rows.clear()
        self.assertEqual(self.request().json()["kind"], "attendance_unavailable")

    def test_current_status_after_edit(self):
        self.record["status"] = "absent"
        data = self.request().json()
        self.assertEqual(data["attendance"]["status"], "absent")
        self.assertIn("present", data["message"])

    def test_legacy_attendance(self):
        del self.notice["attendance_id"]
        self.assertEqual(self.request().json()["kind"], "attendance")

    def test_deleted_or_expired_notification(self):
        self.db.notifications.rows.clear()
        self.assertEqual(self.request().status_code, 404)

    def test_invalid_id(self):
        self.assertEqual(self.request(notification_id="not-a-notification").status_code, 404)

    def test_announcement_and_removed_announcement(self):
        self.notice.update(title="New Announcement", announcement_id=ANNOUNCEMENT)
        self.assertEqual(self.request().json()["announcement_id"], ANNOUNCEMENT)
        self.db.announcements.rows[0]["is_deleted"] = True
        data = self.request().json()
        self.assertEqual(data["kind"], "announcements")
        self.assertNotIn("announcement_id", data)

    def test_category_destinations(self):
        for title, kind in (("Fee Reminder", "fees"), ("Profile Updated", "profile"),
                            ("Account Security Updated", "settings"), ("Inventory Assigned", "inventory"),
                            ("Uniform Assigned", "uniforms"), ("Achievement Points Awarded", "achievements"),
                            ("About Content Updated", "about"), ("Unknown notification", "detail")):
            self.notice["title"] = title
            self.assertEqual(self.request().json()["kind"], kind)

    def test_birthday_notice(self):
        self.notice["notification_kind"] = "birthday"
        self.assertEqual(self.request().json()["kind"], "birthday")


if __name__ == "__main__":
    unittest.main()
