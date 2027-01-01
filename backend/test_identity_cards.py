"""Unit tests for the new stateless QR, with no production DB connection."""
import unittest
from unittest.mock import patch
from types import SimpleNamespace
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient
from identity_cards import make_token, verify_token, member_number, QR_LIFETIME, create_identity_router

class IdentityTokenTests(unittest.TestCase):
    key = b"test-key-for-identity-card-only-not-production"
    uid = "user_12ab34cd56ef"
    issued = 1800000000

    def token(self):
        return make_token(self.uid, self.key, self.issued)

    def test_round_trip_and_boundary(self):
        self.assertEqual(verify_token(self.token(), self.key, self.issued), self.uid)
        self.assertEqual(verify_token(self.token(), self.key, self.issued + QR_LIFETIME - 1), self.uid)

    def test_expiry(self):
        with self.assertRaises(HTTPException) as exc:
            verify_token(self.token(), self.key, self.issued + QR_LIFETIME)
        self.assertEqual(exc.exception.status_code, 410)

    def test_tamper_and_wrong_environment(self):
        p, body, sig = self.token().split(".")
        changed = ("A" if body[0] != "A" else "B") + body[1:]
        for token, key in ((f"{p}.{changed}.{sig}", self.key),
                           (self.token(), b"different-key-for-test-environment"),
                           ("not an attendance token", self.key),
                           ("VSM1.!.!", self.key)):
            with self.assertRaises(HTTPException) as exc:
                verify_token(token, key, self.issued)
            self.assertEqual(exc.exception.status_code, 400)

    def test_future_issued(self):
        with self.assertRaises(HTTPException):
            verify_token(self.token(), self.key, self.issued - 1)

    def test_member_number_immutable(self):
        self.assertEqual(member_number(self.uid), "VSM-12AB34CD56EF")
        self.assertNotEqual(member_number(self.uid), member_number("12ab34cd56ef"))

class FakeCollection:
    def __init__(self, rows):
        self.rows = rows

    async def find_one(self, query, projection=None):
        for row in self.rows:
            if all((row.get(k) != v["$ne"] if isinstance(v, dict) and "$ne" in v
                    else row.get(k) == v) for k, v in query.items()):
                return {k: v for k, v in row.items() if projection is None
                        or projection.get(k) == 1}
        return None


class IdentityEndpointTests(unittest.TestCase):
    def setUp(self):
        self.member = {"user_id": "user_12ab34cd56ef", "name": "Sample Member",
                       "role": "member", "its_no": "12345678", "phone": "1234567890",
                       "email_id": "sample@example.invalid", "parent_contact": "1234567890",
                       "full_address": "Sample address", "birth_date": "01/01/2000",
                       "picture": "data:image/jpeg;base64,TEST", "password_hash": "must-not-leak", "permissions": {}}
        self.marker = {"user_id": "user_000000000001", "name": "Marker", "role": "member",
                       "permissions": {"attendance": True}}
        self.manager = {"user_id": "user_000000000002", "name": "Manager", "role": "member",
                        "permissions": {"members": True}}
        self.admin = {"user_id": "admin_1", "name": "Admin", "role": "admin", "permissions": {}}
        rows = [self.member, self.marker, self.manager, self.admin]
        db = SimpleNamespace(users=FakeCollection(rows), position_tags=FakeCollection([]))
        lookup = {r["user_id"]: r for r in rows}

        async def auth(x_actor: str = Header(default="")):
            row = lookup.get(x_actor)
            if not row:
                raise HTTPException(401)
            return SimpleNamespace(user_id=row["user_id"], role=row["role"],
                                   permissions=row["permissions"], model_dump=lambda: row)

        async def require(permission, user):
            if user.role != "admin" and not user.permissions.get(permission):
                raise HTTPException(403)

        app = FastAPI()
        app.include_router(create_identity_router(db, auth, require))
        self.client = TestClient(app)
        self.env = patch.dict("os.environ", {"VAJIHI_IDENTITY_QR_SECRET": "a" * 64,
                                              "MEMBER_DIRECTORY_SHARE_CONTACTS": "false"})
        self.env.start()
        self.addCleanup(self.env.stop)

    def h(self, row):
        return {"X-Actor": row["user_id"]}

    def test_own_and_authorized_cards(self):
        route = "/identity-card/member/" + self.member["user_id"]
        own = self.client.get("/identity-card/me", headers=self.h(self.member)).json()
        self.assertEqual(own["card"]["its_no"], self.member["its_no"])
        self.assertEqual(own["card"]["email_id"], self.member["email_id"])
        self.assertNotIn("password_hash", own["card"])
        self.assertNotIn("its_masked", own["card"])
        self.assertEqual(self.client.get(route, headers=self.h(self.marker)).status_code, 403)
        manager = self.client.get(route, headers=self.h(self.manager)).json()
        self.assertFalse(manager["can_show_qr"])
        self.assertEqual(manager["card"]["its_no"], self.member["its_no"])
        self.assertNotIn("email_id", manager["card"])
        admin = self.client.get(route, headers=self.h(self.admin)).json()
        self.assertTrue(admin["can_view_contacts"])
        self.assertEqual(admin["card"]["its_no"], self.member["its_no"])
        self.assertFalse(admin["can_show_qr"])
        self.assertEqual(self.client.get("/identity-card/me").status_code, 401)

    def test_qr_permissions_and_verification(self):
        mine = self.client.post("/identity-card/qr", headers=self.h(self.member))
        self.assertEqual(mine.status_code, 200)
        qr = mine.json()["token"]
        path = "/identity-card/verify"
        self.assertEqual(self.client.post(path, json={"token": qr}, headers=self.h(self.member)).status_code, 403)
        self.assertEqual(self.client.post(path, json={"token": qr}, headers=self.h(self.manager)).status_code, 403)
        result = self.client.post(path, json={"token": qr}, headers=self.h(self.marker))
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json(), {"user_id": self.member["user_id"], "name": self.member["name"]})
        self.assertEqual(self.client.post("/identity-card/qr", headers=self.h(self.admin)).status_code, 403)
        self.assertEqual(self.client.post(path, json={"token": qr}).status_code, 401)

    def test_verify_picture_is_opt_in_and_permission_checked(self):
        qr = self.client.post("/identity-card/qr", headers=self.h(self.member)).json()["token"]
        path = "/identity-card/verify?include_picture=true"
        denied = self.client.post(path, json={"token": qr}, headers=self.h(self.member))
        self.assertEqual(denied.status_code, 403)
        result = self.client.post(path, json={"token": qr}, headers=self.h(self.marker))
        self.assertEqual(result.status_code, 200)
        self.assertEqual(result.json(), {"user_id": self.member["user_id"], "name": self.member["name"],
                                         "picture": self.member["picture"]})
        self.assertEqual(result.headers["cache-control"], "private, no-store")

    def test_missing_key_disables_only_qr(self):
        with patch.dict("os.environ", {"VAJIHI_IDENTITY_QR_SECRET": ""}):
            self.assertEqual(self.client.get("/identity-card/me", headers=self.h(self.member)).status_code, 200)
            self.assertEqual(self.client.post("/identity-card/qr", headers=self.h(self.member)).status_code, 503)


if __name__ == "__main__":
    unittest.main()
