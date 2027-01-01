"""Regression tests with synthetic data. No network/production database used."""
import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from starlette.requests import Request

from performance import (
    attendance_stats, attendance_stats_pipeline, session_user_pipeline,
    populate_uniform_stats, uniform_list_projection,
    ReadCompressionMiddleware, RequestTimingMiddleware,
)

# Override DB settings for import only; never start the app lifespan.
with patch.dict(os.environ, {
    "MONGO_URL": "mongodb://127.0.0.1:27017/?connect=false",
    "DB_NAME": "performance_unit_test_only",
}):
    import server


class Cursor:
    def __init__(self, rows):
        self.rows = rows

    async def to_list(self, length):
        return self.rows if length is None else self.rows[:length]

    def sort(self, *args):
        return self

    async def __aiter__(self):
        for row in self.rows:
            yield row


class Collection:
    """Minimal fake for projection and query-shape checks, not a Mongo emulator."""
    def __init__(self, rows):
        self.rows = rows
        self.calls = []

    def find(self, query, fields=None):
        self.calls.append((query, fields))
        return Cursor(self.rows)

    def aggregate(self, pipeline):
        self.calls.append(pipeline)
        return Cursor(self.rows)


class PerformanceTests(unittest.IsolatedAsyncioTestCase):
    def test_session_projection(self):
        fields = server.User.model_fields
        for photo in (False, True):
            pipeline = session_user_pipeline("example", fields, photo)
            self.assertEqual(pipeline[0], {"$match": {"session_token": "example"}})
            lookup = pipeline[-1]["$lookup"]
            self.assertEqual(lookup["foreignField"], "user_id")
            projection = lookup["pipeline"][0]["$project"]
            self.assertEqual("picture" in projection, photo)
            self.assertIn("permissions", projection)
            self.assertNotIn("password_hash", projection)
            self.assertNotIn("expo_push_token", projection)

    async def test_auth_revalidates_and_preserves_profile_photo(self):
        user = {"user_id": "u1", "username": "sample", "name": "Sample", "role": "member",
                "picture": "data:image/jpeg;base64,TEST", "permissions": {"attendance": True}}
        sessions = Collection([{"expires_at": datetime.now(timezone.utc) + timedelta(minutes=5),
                                "account": [user]}])
        def request(path):
            return Request({"type": "http", "method": "GET", "path": path,
                            "headers": [(b"authorization", b"Bearer example")]})
        with patch.object(server, "db", SimpleNamespace(user_sessions=sessions)), patch.dict(
            os.environ, {"REQUIRE_COMPLETE_PROFILE": "false"}
        ):
            actor = await server.get_current_user(request("/api/auth/me"), None)
            self.assertEqual(actor.picture, user["picture"])
            self.assertTrue(actor.permissions.attendance)
            await server.get_current_user(request("/api/attendance/my-stats"), None)
            self.assertNotIn("picture", sessions.calls[-1][-1]["$lookup"]["pipeline"][0]["$project"])
            sessions.rows[0]["account"][0]["permissions"]["attendance"] = False
            actor = await server.get_current_user(request("/api/attendance/my-stats"), None)
            with self.assertRaises(HTTPException) as denied:
                await server.require_permission("attendance", actor)
            self.assertEqual(denied.exception.status_code, 403)
            sessions.rows[0]["expires_at"] = datetime.now(timezone.utc) - timedelta(minutes=1)
            with self.assertRaises(HTTPException) as expired:
                await server.get_current_user(request("/api/auth/me"), None)
            self.assertEqual(expired.exception.status_code, 401)
            sessions.rows[0]["expires_at"] = datetime.now(timezone.utc) + timedelta(minutes=5)
            sessions.rows[0]["account"] = []
            with self.assertRaises(HTTPException) as missing:
                await server.get_current_user(request("/api/auth/me"), None)
            self.assertEqual(missing.exception.status_code, 404)
            sessions.rows.clear()
            with self.assertRaises(HTTPException) as revoked:
                await server.get_current_user(request("/api/auth/me"), None)
            self.assertEqual(revoked.exception.status_code, 401)

    async def test_complete_profile_guard_still_loads_picture(self):
        sessions = Collection([{"expires_at": datetime.now(timezone.utc) + timedelta(minutes=5),
                                "account": [{"user_id": "u1", "username": "sample", "name": "Sample"}]}])
        request = Request({"type": "http", "method": "GET", "path": "/api/attendance/my-stats",
                           "headers": [(b"authorization", b"Bearer example")]})
        with patch.object(server, "db", SimpleNamespace(user_sessions=sessions)), patch.dict(
            os.environ, {"REQUIRE_COMPLETE_PROFILE": "true"}
        ):
            with self.assertRaises(HTTPException) as denied:
                await server.get_current_user(request, None)
            self.assertEqual(denied.exception.status_code, 403)
            self.assertIn("picture", sessions.calls[0][-1]["$lookup"]["pipeline"][0]["$project"])

    async def test_stats_batch_and_legacy_match(self):
        rows = [
            {"_id": {"type": "practice", "session": "s1"}, "present": 1, "absent": 2},
            {"_id": {"type": "practice", "session": "s2"}, "present": 1, "absent": 0},
            {"_id": {"type": "khidmat", "session": None}, "present": 2, "absent": 1},
        ]
        self.assertEqual(attendance_stats(rows, ("practice", "khidmat", "duties"), False)["khidmat"],
                         {"present": 2, "absent": 1, "total": 3, "percentage": 67})
        stats = attendance_stats(rows, ("practice", "khidmat", "duties"), True)
        self.assertEqual(stats["practice"], {"present": 2, "absent": 2, "sessions": 2, "percentage": 50.0})
        self.assertEqual(stats["khidmat"]["percentage"], 66.67)
        self.assertEqual(stats["duties"]["percentage"], 0)
        collection = Collection(rows)
        actor = server.User(user_id="u1", username="sample", name="Sample")
        with patch.object(server, "db", SimpleNamespace(attendance=collection)):
            batch = await server.get_all_my_attendance_stats(actor)
            self.assertEqual(batch["duties"]["total"], 0)
            self.assertEqual(len(collection.calls), 1)
            self.assertEqual(collection.calls[0][0]["$match"]["user_id"], "u1")
            with self.assertRaises(HTTPException) as denied:
                await server.get_all_overall_attendance_stats(actor)
            self.assertEqual(denied.exception.status_code, 403)
            actor.permissions.attendance = True
            self.assertEqual(await server.get_all_overall_attendance_stats(actor), stats)
            self.assertNotIn("user_id", collection.calls[-1][0]["$match"])

    async def test_roster_projection_defaults_and_opt_in(self):
        users = Collection([])
        actor = server.User(user_id="u1", username="sample", name="Sample")
        with patch.object(server, "db", SimpleNamespace(users=users)):
            await server.get_attendance_members(actor)
            self.assertEqual(users.calls[-1][1]["picture"], 1)
            await server.get_attendance_members(actor, False)
            self.assertNotIn("picture", users.calls[-1][1])
            self.assertEqual(users.calls[-1][0], {"role": {"$ne": "admin"}})

    async def test_catalog_totals_one_query_and_empty_catalog(self):
        inventory = Collection([
            {"catalog_id": "a", "total_quantity": 5, "available_quantity": 2, "assigned_quantity": 2,
             "repair_quantity": 1},
            {"catalog_id": "a", "total_quantity": 3, "available_quantity": 2, "damaged_quantity": 1},
        ])
        self.assertEqual(await populate_uniform_stats([], inventory), [])
        self.assertEqual(len(inventory.calls), 0)
        result = await populate_uniform_stats([{"catalog_id": "a"}, {"catalog_id": "b"}], inventory)
        self.assertEqual(len(inventory.calls), 1)
        self.assertEqual(result[0]["stats"], {"total": 8, "available": 4, "assigned": 2, "not_usable": 2})
        self.assertEqual(result[1]["stats"]["total"], 0)
        self.assertEqual(uniform_list_projection(False), {"_id": 0})
        self.assertEqual(uniform_list_projection(True)["images"], {"$slice": 1})
        self.assertNotIn("components", uniform_list_projection(True))


class MiddlewareTests(unittest.TestCase):
    def test_compression_opt_in_and_qr_excluded(self):
        app = FastAPI()

        @app.get("/api/uniforms/catalog")
        @app.get("/api/identity-card/me")
        def large():
            return {"image": "x" * 20_000}

        app.add_middleware(ReadCompressionMiddleware)
        c = TestClient(app)
        compressed = c.get("/api/uniforms/catalog", headers={"Accept-Encoding": "gzip"})
        self.assertEqual(compressed.headers.get("content-encoding"), "gzip")
        self.assertEqual(len(compressed.json()["image"]), 20_000)
        plain = c.get("/api/uniforms/catalog", headers={"Accept-Encoding": "identity"})
        self.assertNotIn("content-encoding", plain.headers)
        card = c.get("/api/identity-card/me", headers={"Accept-Encoding": "gzip"})
        self.assertNotIn("content-encoding", card.headers)

    def test_timing_logs_route_not_identifier(self):
        app = FastAPI()

        @app.get("/api/demo/{member_id}")
        def large(member_id: str):
            return {"data": "x" * 300_000}

        app.add_middleware(RequestTimingMiddleware)
        with self.assertLogs("vajihi.performance", "INFO") as logs:
            response = TestClient(app).get("/api/demo/PRIVATE_ID?secret=SECRET_VALUE")
        self.assertEqual(response.status_code, 200)
        content = "\n".join(logs.output)
        self.assertIn("route=/api/demo/{member_id}", content)
        self.assertNotIn("PRIVATE_ID", content)
        self.assertNotIn("SECRET_VALUE", content)


if __name__ == "__main__":
    unittest.main()
