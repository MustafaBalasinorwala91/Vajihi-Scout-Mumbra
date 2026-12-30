"""Isolated release notification tests, without real recipients or Mongo."""
import json
import unittest
from types import SimpleNamespace
from unittest.mock import AsyncMock

from app_releases import announced_production_release, parse_release
from app_release_notifications import queue_release_once, TITLE, AUDIENCE
from notification_navigation import push_preview, push_routing_data, resolve_notification_target
from test_app_releases import sample
from test_notification_navigation import FakeCollection, NOTICE


class AnnouncementPolicyTests(unittest.TestCase):
    def test_opt_in_only(self):
        for raw in ("", json.dumps(sample()), json.dumps(sample(announce_update=False)),
                    json.dumps(sample(channel="push-test", announce_update=True))):
            self.assertIsNone(announced_production_release(raw))
        self.assertEqual(announced_production_release(json.dumps(sample(announce_update=True))), sample())

    def test_flag_not_public_and_type_checked(self):
        self.assertNotIn("announce_update", parse_release(json.dumps(sample(announce_update=True))))
        for flag in ("true", 1, None, [], {}):
            with self.subTest(flag=flag), self.assertRaises(ValueError):
                parse_release(json.dumps(sample(announce_update=flag)))


class ReceiptCollection:
    def __init__(self):
        self.rows = {}

    async def update_one(self, query, update, *, upsert, session):
        assert upsert and session is not None
        key = query["_id"]
        if key in self.rows:
            return SimpleNamespace(upserted_id=None)
        self.rows[key] = update["$setOnInsert"]
        return SimpleNamespace(upserted_id=key)


class TransactionSession:
    """Simulate commit/rollback; a real transaction is supplied by Motor."""
    def __init__(self, receipt_collection):
        self.collection = receipt_collection

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def with_transaction(self, callback):
        backup = self.collection.rows.copy()
        try:
            return await callback(self)
        except Exception:
            self.collection.rows = backup
            raise


class QueueTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.receipts = ReceiptCollection()
        self.db = SimpleNamespace(app_release_dispatches=self.receipts)
        self.client = SimpleNamespace(start_session=AsyncMock(side_effect=lambda: TransactionSession(self.receipts)))
        self.queue = AsyncMock()
        self.raw = json.dumps(sample(announce_update=True))

    async def enqueue(self, raw=None):
        return await queue_release_once(self.db, self.client, self.queue, self.raw if raw is None else raw)

    async def test_one_notice_batch_per_version_code(self):
        self.assertTrue(await self.enqueue())
        self.assertFalse(await self.enqueue())
        self.assertFalse(await self.enqueue(json.dumps(sample(announce_update=True, release_notes=["New notes"]))))
        self.queue.assert_awaited_once()
        args, kwargs = self.queue.await_args
        self.assertEqual(args[0], TITLE)
        self.assertIn(sample()["version"], args[1])
        self.assertEqual(args[2], AUDIENCE)
        self.assertEqual(kwargs["notification_kind"], "app_release")
        self.assertIsInstance(kwargs["session"], TransactionSession)
        self.assertTrue(await self.enqueue(json.dumps(sample(version="4.4.0", version_code=51, announce_update=True))))
        self.assertEqual(self.queue.await_count, 2)
        self.assertEqual(len(self.receipts.rows), 2)

    async def test_receipt_rolls_back_when_queue_fails(self):
        self.queue.side_effect = RuntimeError("simulated queue failure")
        with self.assertRaises(RuntimeError):
            await self.enqueue()
        self.assertEqual(self.receipts.rows, {})
        self.queue.side_effect = None
        self.assertTrue(await self.enqueue())
        self.assertFalse(await self.enqueue())
        self.assertEqual(len(self.receipts.rows), 1)

    async def test_disabled_test_invalid_never_touch_database(self):
        for raw in ("", json.dumps(sample()), json.dumps(sample(channel="push-test", announce_update=True))):
            self.assertFalse(await self.enqueue(raw))
        with self.assertRaises(ValueError):
            await self.enqueue(json.dumps(sample(download_url="https://evil.invalid", announce_update=True)))
        self.client.start_session.assert_not_awaited()
        self.queue.assert_not_awaited()


class NotificationTests(unittest.IsolatedAsyncioTestCase):
    async def test_public_release_preview_and_target(self):
        row = {
            "notification_id": NOTICE, "user_id": "alice", "notification_kind": "app_release",
            "title": TITLE, "message": "Vajihi Scout Mumbra 4.3.0 is now available.",
        }
        for privacy in (True, False, None):
            self.assertEqual(push_preview(row, privacy), (TITLE, row["message"]))
        db = SimpleNamespace(notifications=FakeCollection([row]))
        target = await resolve_notification_target(db, "alice", NOTICE)
        self.assertEqual(target, {"kind": "app_update", "title": TITLE, "message": row["message"]})
        self.assertEqual(
            push_routing_data(NOTICE, app_update=True),
            {"screen": "notifications", "notification_id": NOTICE, "app_update": True},
        )
        self.assertEqual(push_routing_data("bad", app_update=True), {"screen": "notifications"})
        self.assertEqual(push_routing_data(NOTICE), {"screen": "notifications", "notification_id": NOTICE})


if __name__ == "__main__":
    unittest.main()
