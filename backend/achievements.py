"""Live Scout points and a separate, authorized fee-compliance score."""
import hashlib
import json
from datetime import date, datetime, timedelta, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, Field, StrictBool

IST = timezone(timedelta(hours=5, minutes=30))
CATEGORIES = ("practice", "khidmat", "duties", "special_event", "outstanding", "extra")
DEFAULT_RULES = dict(zip(CATEGORIES, (10, 10, 10, 15, 20, 10)))
LABELS = dict(zip(CATEGORIES, ("Practice", "Khidmat", "Duties", "Special event", "Outstanding performance", "Extra contribution")))
ATTENDANCE = CATEGORIES[:3]
BONUS = CATEGORIES[3:]
Period = Literal["month", "year", "all"]
FEE_POINTS = 10


def today_ist():
    return datetime.now(IST).date()


def period_bounds(period, today=None):
    today = today or today_ist()
    start = (
        today.replace(day=1) if period == "month"
        else today.replace(month=1, day=1) if period == "year"
        else date(1900, 1, 1)
    )
    return start.isoformat(), today.isoformat()


def level(points):
    for minimum, title in (
        (1500, "Elite Scout"), (1000, "Platinum Achiever"), (600, "Gold Achiever"),
        (300, "Silver Achiever"), (100, "Bronze Achiever"), (0, "Rising Scout"),
    ):
        if points >= minimum:
            return title


class Rules(BaseModel):
    practice: int = Field(10, strict=True, ge=0, le=100)
    khidmat: int = Field(10, strict=True, ge=0, le=100)
    duties: int = Field(10, strict=True, ge=0, le=100)
    special_event: int = Field(15, strict=True, ge=0, le=100)
    outstanding: int = Field(20, strict=True, ge=0, le=100)
    extra: int = Field(10, strict=True, ge=0, le=100)


class BonusRequest(BaseModel):
    user_id: str = Field(min_length=1, max_length=200)
    category: Literal["special_event", "outstanding", "extra"]
    date: str = Field(min_length=10, max_length=10)
    reason: str = Field(min_length=3, max_length=200)
    request_id: str = Field(min_length=8, max_length=128)


class RevokeRequest(BaseModel):
    reason: str = Field(min_length=3, max_length=200)


class BirthdayPreference(BaseModel):
    share: StrictBool


def parse_birth(value):
    if not isinstance(value, str):
        return None
    for fmt in ("%d/%m/%Y", "%Y-%m-%d"):
        try:
            dob = datetime.strptime(value.strip(), fmt).date()
            if dob <= today_ist() and dob.year >= 1900:
                return dob
        except ValueError:
            continue
    return None


def adult(dob, today=None):
    today = today or today_ist()
    return bool(dob and (today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day))) >= 18)


async def get_rules(db):
    doc = await db.achievement_settings.find_one({"_id": "rules"}, {"_id": 0, "rules": 1})
    return Rules(**(doc or {}).get("rules", DEFAULT_RULES)).model_dump()


def attendance_pipeline(start, end, user_ids):
    return [
        {"$match": {
            "user_id": {"$in": user_ids}, "status": "present",
            "attendance_type": {"$in": list(ATTENDANCE)},
            "date": {"$gte": start, "$lte": end, "$regex": r"^\d{4}-\d{2}-\d{2}$"},
        }},
        # One award per date and attendance type, even for duplicate legacy rows.
        {"$group": {"_id": {
            "user_id": "$user_id", "category": "$attendance_type", "date": "$date"
        }}},
    ]


def bonus_match(start, end, user_ids):
    return {
        "user_id": {"$in": user_ids}, "category": {"$in": list(BONUS)},
        "date": {"$gte": start, "$lte": end}, "revoked": {"$ne": True},
    }


def rank_rows(members, attendance_counts, bonus_totals, rules):
    rows = []
    for member in members:
        uid = member["user_id"]
        scores = {key: 0 for key in CATEGORIES}
        for key in ATTENDANCE:
            scores[key] = attendance_counts.get((uid, key), 0) * rules[key]
        for key in BONUS:
            scores[key] = bonus_totals.get((uid, key), 0)
        total = sum(scores.values())
        rows.append({
            "user_id": uid, "name": member["name"], "instrument": member.get("instrument"),
            "points": total, "breakdown": scores, "level": level(total),
        })
    rows.sort(key=lambda row: (-row["points"], row["name"].casefold(), row["user_id"]))
    previous, shared_rank = None, None
    for i, row in enumerate(rows, 1):
        if row["points"] != previous:
            shared_rank = i if row["points"] > 0 else None
        row["rank"] = shared_rank
        previous = row["points"]
    return rows


async def leaderboard(db, period):
    start, end = period_bounds(period)
    rules = await get_rules(db)
    members = await db.users.find(
        {"role": "member"},
        {"_id": 0, "user_id": 1, "name": 1, "instrument": 1},
    ).to_list(None)
    members = [m for m in members if isinstance(m.get("user_id"), str) and isinstance(m.get("name"), str)]
    ids = [m["user_id"] for m in members]
    counts = await db.attendance.aggregate(attendance_pipeline(start, end, ids) + [
        {"$group": {"_id": {"user_id": "$_id.user_id", "category": "$_id.category"}, "count": {"$sum": 1}}},
    ]).to_list(None)
    bonuses = await db.achievement_bonuses.aggregate([
        {"$match": bonus_match(start, end, ids)},
        {"$group": {"_id": {"user_id": "$user_id", "category": "$category"}, "points": {"$sum": "$points"}}},
    ]).to_list(None)
    return rank_rows(
        members,
        {(r["_id"]["user_id"], r["_id"]["category"]): r["count"] for r in counts},
        {(r["_id"]["user_id"], r["_id"]["category"]): r["points"] for r in bonuses},
        rules,
    ), rules, start, end


def can_view_fees(actor, uid):
    return actor.role == "admin" or actor.user_id == uid or actor.permissions.fees is True


async def fee_compliance(db, uid, start, end):
    months = await db.fees.distinct("month", {
        "user_id": uid, "status": "paid", "is_deleted": {"$ne": True},
        "month": {"$gte": start[:7], "$lte": end[:7], "$regex": r"^\d{4}-(0[1-9]|1[0-2])$"},
    })
    months = sorted(months, reverse=True)
    return {"points": FEE_POINTS * len(months), "months": months, "points_per_month": FEE_POINTS}


async def points_history(db, uid, start, end, rules, offset, limit):
    count = offset + limit + 1
    attendance = await db.attendance.aggregate(attendance_pipeline(start, end, [uid]) + [
        {"$sort": {"_id.date": -1, "_id.category": 1}}, {"$limit": count},
    ]).to_list(count)
    manual = await db.achievement_bonuses.find(
        bonus_match(start, end, [uid]),
        {"_id": 0, "bonus_id": 1, "date": 1, "category": 1, "points": 1, "reason": 1, "awarded_by_name": 1},
    ).sort([("date", -1), ("bonus_id", 1)]).limit(count).to_list(count)
    history = [{
        "id": f"attendance:{r['_id']['date']}:{r['_id']['category']}",
        "date": r["_id"]["date"], "category": r["_id"]["category"],
        "points": rules[r["_id"]["category"]], "reason": "Marked present", "kind": "attendance",
    } for r in attendance]
    history.extend({
        "id": r["bonus_id"], "date": r["date"], "category": r["category"],
        "points": r["points"], "reason": r["reason"], "kind": "bonus",
        "awarded_by_name": r.get("awarded_by_name"),
    } for r in manual)
    history.sort(key=lambda r: r["id"])
    history.sort(key=lambda r: r["date"], reverse=True)
    return history[offset:offset + limit], len(history) > offset + limit


def create_achievement_router(db, client, get_current_user, require_admin, queue_notifications):
    router = APIRouter(prefix="/achievements", tags=["Scout Achievements"])

    @router.get("/leaderboard")
    async def get_leaderboard(period: Period = "year", _actor=Depends(get_current_user)):
        rows, rules, start, end = await leaderboard(db, period)
        return {"period": period, "start": start, "end": end, "rules": rules, "members": rows}

    @router.put("/rules")
    async def update_rules(rules: Rules, admin=Depends(require_admin)):
        async def save(tx):
            prior = await db.achievement_settings.find_one({"_id": "rules"}, session=tx)
            await db.achievement_settings.update_one(
                {"_id": "rules"}, {"$set": {"rules": rules.model_dump(), "updated_by": admin.user_id, "updated_at": datetime.now(timezone.utc)}},
                upsert=True, session=tx,
            )
            await db.achievement_audit.insert_one({
                "action": "rules", "actor": admin.user_id, "previous": (prior or {}).get("rules", DEFAULT_RULES),
                "current": rules.model_dump(), "created_at": datetime.now(timezone.utc),
            }, session=tx)
        async with await client.start_session() as tx:
            await tx.with_transaction(save)
        return {"rules": rules.model_dump()}

    @router.get("/members/{user_id}")
    async def member_score(
        user_id: str, period: Period = "year", summary_only: bool = False,
        offset: int = Query(0, ge=0, le=5000), limit: int = Query(30, ge=1, le=100),
        actor=Depends(get_current_user),
    ):
        rows, rules, start, end = await leaderboard(db, period)
        row = next((r for r in rows if r["user_id"] == user_id), None)
        if not row:
            raise HTTPException(404, "Member not found")
        result = {"member": row, "rules": rules, "period": period, "start": start, "end": end}
        if not summary_only:
            history, more = await points_history(db, user_id, start, end, rules, offset, limit)
            result.update({"history": history, "has_more": more})
            # Never query or emit fee data for an unauthorized viewer.
            if can_view_fees(actor, user_id):
                result["fee_compliance"] = await fee_compliance(db, user_id, start, end)
        return result

    @router.post("/bonus")
    async def award_bonus(data: BonusRequest, admin=Depends(require_admin)):
        try:
            awarded_on = date.fromisoformat(data.date)
            if awarded_on.isoformat() != data.date or awarded_on > today_ist() or awarded_on.year < 1900:
                raise ValueError
        except ValueError:
            raise HTTPException(422, "Enter a valid date not in the future") from None
        reason = data.reason.strip()
        if len(reason) < 3:
            raise HTTPException(422, "Enter an award reason")
        key = "bonus_" + hashlib.sha256(json.dumps([admin.user_id, data.request_id]).encode()).hexdigest()
        fingerprint = hashlib.sha256(json.dumps([data.user_id, data.category, data.date, reason]).encode()).hexdigest()
        async def save(tx):
            previous = await db.achievement_bonuses.find_one({"_id": key}, session=tx)
            if previous:
                if previous["fingerprint"] != fingerprint:
                    raise HTTPException(409, "Request ID already used")
                return previous["points"]
            if not await db.users.find_one({"user_id": data.user_id, "role": "member"}, {"_id": 1}, session=tx):
                raise HTTPException(404, "Member not found")
            settings = await db.achievement_settings.find_one({"_id": "rules"}, session=tx)
            rules = Rules(**(settings or {}).get("rules", DEFAULT_RULES)).model_dump()
            points = rules[data.category]
            if points <= 0:
                raise HTTPException(409, "This award is disabled")
            await db.achievement_bonuses.insert_one({
                "_id": key, "bonus_id": key, "fingerprint": fingerprint,
                "user_id": data.user_id, "category": data.category, "date": data.date,
                "points": points, "reason": reason, "awarded_by": admin.user_id,
                "awarded_by_name": admin.name, "created_at": datetime.now(timezone.utc), "revoked": False,
            }, session=tx)
            await queue_notifications(
                "Achievement Points Awarded", f"You earned {points} points for {LABELS[data.category]}.",
                {"user_id": data.user_id}, session=tx,
            )
            return points
        async with await client.start_session() as tx:
            points = await tx.with_transaction(save)
        return {"bonus_id": key, "points": points}

    @router.post("/bonus/{bonus_id}/revoke")
    async def revoke_bonus(bonus_id: str, data: RevokeRequest, admin=Depends(require_admin)):
        reason = data.reason.strip()
        if len(reason) < 3:
            raise HTTPException(422, "Enter a correction reason")
        async def remove(tx):
            row = await db.achievement_bonuses.find_one({"_id": bonus_id}, session=tx)
            if not row:
                raise HTTPException(404, "Award not found")
            if row.get("revoked"):
                return
            await db.achievement_bonuses.update_one({"_id": bonus_id}, {"$set": {
                "revoked": True, "revoked_by": admin.user_id, "revoked_reason": reason,
                "revoked_at": datetime.now(timezone.utc),
            }}, session=tx)
            await queue_notifications("Achievement Points Corrected", "An achievement award was corrected by the administrator.", {"user_id": row["user_id"]}, session=tx)
        async with await client.start_session() as tx:
            await tx.with_transaction(remove)
        return {"message": "Award revoked"}

    @router.get("/birthday-preference")
    async def get_birthday_preference(actor=Depends(get_current_user)):
        member = await db.users.find_one({"user_id": actor.user_id}, {"birth_date": 1, "birthday_share": 1})
        eligible = adult(parse_birth((member or {}).get("birth_date")))
        return {"share": eligible and (member or {}).get("birthday_share") is True, "eligible": eligible}

    @router.put("/birthday-preference")
    async def set_birthday_preference(data: BirthdayPreference, actor=Depends(get_current_user)):
        member = await db.users.find_one({"user_id": actor.user_id}, {"birth_date": 1})
        eligible = adult(parse_birth((member or {}).get("birth_date")))
        if data.share and not eligible:
            raise HTTPException(403, "Community birthday sharing is available to members aged 18 and above.")
        await db.users.update_one({"user_id": actor.user_id}, {"$set": {"birthday_share": data.share}})
        return {"share": data.share, "eligible": eligible}

    return router
