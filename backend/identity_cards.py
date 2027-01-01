"""Read-only membership cards and short-lived QR verification.

Scanning does not save attendance. The existing bulk endpoint remains the only
writer when the marking screen submits its complete attendance map.
"""
import base64
import hmac
import json
import os
import re
import time
from datetime import datetime, timezone, timedelta

from fastapi import APIRouter, Depends, HTTPException, Response
from pydantic import BaseModel, Field

QR_LIFETIME = 60
TOKEN_PREFIX = "VSM1"
PUBLIC_FIELDS = ("user_id", "name", "role", "picture", "instrument",
                 "joining_year", "tag", "badge")
CONTACT_FIELDS = ("phone", "email_id", "parent_contact", "full_address",
                  "birth_date", "age")


def _secret():
    key = os.environ.get("VAJIHI_IDENTITY_QR_SECRET", "").strip()
    if len(key.encode("utf-8")) < 32:
        raise HTTPException(503, "Attendance QR is not configured")
    return key.encode("utf-8")


def _encode(raw):
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _decode(encoded):
    if not re.fullmatch(r"[A-Za-z0-9_-]+", encoded):
        raise ValueError("Invalid encoding")
    return base64.b64decode(encoded + "=" * (-len(encoded) % 4),
                            altchars=b"-_", validate=True)


def make_token(user_id, key, now):
    payload = _encode(json.dumps(
        {"sub": user_id, "iat": now, "exp": now + QR_LIFETIME,
         "purpose": "attendance-card"},
        separators=(",", ":"), ensure_ascii=True,
    ).encode("utf-8"))
    message = f"{TOKEN_PREFIX}.{payload}"
    signature = _encode(hmac.digest(key, message.encode("ascii"), "sha256"))
    return f"{message}.{signature}"


def verify_token(token, key, now):
    try:
        if not isinstance(token, str) or not 10 <= len(token) <= 1024:
            raise ValueError
        prefix, encoded, signed = token.split(".")
        if prefix != TOKEN_PREFIX:
            raise ValueError
        message = f"{prefix}.{encoded}".encode("ascii")
        if not hmac.compare_digest(_decode(signed), hmac.digest(key, message, "sha256")):
            raise ValueError
        payload = json.loads(_decode(encoded))
        if not isinstance(payload, dict) or set(payload) != {"sub", "iat", "exp", "purpose"}:
            raise ValueError
        issued, expires = payload["iat"], payload["exp"]
        if (payload["purpose"] != "attendance-card"
                or type(issued) is not int or type(expires) is not int
                or expires - issued != QR_LIFETIME or issued > now
                or not isinstance(payload["sub"], str)
                or not 1 <= len(payload["sub"]) <= 200):
            raise ValueError
    except (ValueError, TypeError, KeyError, UnicodeError, OverflowError):
        raise HTTPException(400, "Invalid Vajihi attendance QR")
    if expires <= now:
        raise HTTPException(410, "QR expired. Ask the member to refresh their card.")
    return payload["sub"]


def member_number(user_id):
    # Retain all 12 characters of the existing unique generated user ID.
    if re.fullmatch(r"user_[0-9a-f]{12}", user_id):
        return "VSM-" + user_id[5:].upper()
    # Legacy/admin identifiers are encoded losslessly, in a separate namespace.
    return "VSM-ID-" + _encode(user_id.encode("utf-8"))


def current_age(birth_date, fallback):
    try:
        born = datetime.strptime(birth_date, "%d/%m/%Y").date()
        today = datetime.now(timezone(timedelta(hours=5, minutes=30))).date()
        if born <= today:
            return str(today.year - born.year -
                       ((today.month, today.day) < (born.month, born.day)))
    except (ValueError, TypeError):
        pass
    return fallback


class VerifyIdentityQR(BaseModel):
    token: str = Field(min_length=10, max_length=1024)


def create_identity_router(db, get_current_user, require_permission):
    router = APIRouter(prefix="/identity-card", tags=["Identity cards"])

    async def card_data(document, can_view_its, can_view_contacts, own):
        card = {field: document.get(field) for field in PUBLIC_FIELDS}
        card["member_number"] = member_number(document["user_id"])
        tag = document.get("tag")
        position = await db.position_tags.find_one(
            {"value": tag, "active": True}, {"_id": 0, "name": 1}
        ) if isinstance(tag, str) and tag else None
        card["position"] = (position or {}).get("name") or (
            tag.replace("_", " ").title() if isinstance(tag, str) and tag
            else ("Administrator" if document.get("role") == "admin" else "Scout Member")
        )
        if can_view_its:
            # The authorized card owner, member managers and admin may see the complete ITS.
            # This value is never included in a QR token or a scanner response.
            card["its_no"] = document.get("its_no")
        if can_view_contacts:
            card.update({field: document.get(field) for field in CONTACT_FIELDS})
            card["age"] = current_age(document.get("birth_date"), document.get("age"))
        return {
            "card": card,
            "can_view_its": bool(can_view_its),
            "can_view_contacts": bool(can_view_contacts),
            "can_show_qr": own and document.get("role") != "admin",
            "is_own": own,
        }

    @router.get("/me")
    async def my_card(response: Response, user=Depends(get_current_user)):
        response.headers["Cache-Control"] = "private, no-store"
        return await card_data(user.model_dump(), True, True, True)

    @router.get("/member/{user_id}")
    async def member_card(user_id: str, response: Response,
                          user=Depends(get_current_user)):
        response.headers["Cache-Control"] = "private, no-store"
        if user_id == user.user_id:
            return await card_data(user.model_dump(), True, True, True)
        await require_permission("members", user)
        projection = {field: 1 for field in (*PUBLIC_FIELDS, *CONTACT_FIELDS, "its_no")}
        projection["_id"] = 0
        query = {"user_id": user_id}
        if user.role != "admin":
            query["role"] = "member"
        document = await db.users.find_one(query, projection)
        if not document:
            raise HTTPException(404, "Member not found")
        # Match the existing /admin/user-profile visibility rules.
        share = os.getenv("MEMBER_DIRECTORY_SHARE_CONTACTS", "false").strip().lower() == "true"
        contacts = user.role == "admin" or (share and document.get("role") == "member")
        return await card_data(document, True, contacts, False)

    @router.post("/qr")
    async def my_qr(response: Response, user=Depends(get_current_user)):
        response.headers["Cache-Control"] = "private, no-store"
        if user.role == "admin":
            raise HTTPException(403, "Administrator accounts are not in the attendance roster")
        now = int(time.time())
        return {"token": make_token(user.user_id, _secret(), now),
                "expires_in": QR_LIFETIME}

    @router.post("/verify")
    async def verify_qr(data: VerifyIdentityQR, response: Response,
                        user=Depends(get_current_user), include_picture: bool = False):
        response.headers["Cache-Control"] = "private, no-store"
        await require_permission("attendance", user)
        member_id = verify_token(data.token, _secret(), int(time.time()))
        fields = {"_id": 0, "user_id": 1, "name": 1}
        if include_picture:
            fields["picture"] = 1
        member = await db.users.find_one(
            {"user_id": member_id, "role": {"$ne": "admin"}}, fields,
        )
        if not member:
            raise HTTPException(404, "Member is no longer eligible for attendance")
        return {"user_id": member["user_id"], "name": member["name"],
                **({"picture": member.get("picture")} if include_picture else {})}

    return router
