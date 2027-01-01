"""Read-path optimizations; no persistent cache and no changes to mutations."""
import logging
import time
from pathlib import Path

from starlette.middleware.gzip import GZipMiddleware

log = logging.getLogger("vajihi.performance")
ATTENDANCE_TYPES = ("practice", "khidmat", "duties")


def session_user_pipeline(token, user_fields, include_picture):
    # One indexed lookup, then one join on the existing unique users.user_id.
    # Only User model fields leave MongoDB; never fetch password hashes or tokens.
    projection = {name: 1 for name in user_fields if include_picture or name != "picture"}
    projection["_id"] = 0
    return [
        {"$match": {"session_token": token}},
        {"$limit": 1},
        {"$project": {"_id": 0, "user_id": 1, "expires_at": 1}},
        {"$lookup": {
            "from": "users", "localField": "user_id", "foreignField": "user_id",
            "pipeline": [{"$project": projection}], "as": "account",
        }},
    ]


def attendance_stats_pipeline(query):
    # Aggregate distinct session/status groups in MongoDB instead of reading
    # every attendance document across the network.
    return [
        {"$match": query},
        {"$group": {
            "_id": {"type": "$attendance_type", "session": "$session_id"},
            "present": {"$sum": {"$cond": [{"$eq": ["$status", "present"]}, 1, 0]}},
            "absent": {"$sum": {"$cond": [{"$eq": ["$status", "absent"]}, 1, 0]}},
        }},
    ]


def attendance_stats(rows, types, overall):
    result = {kind: {"present": 0, "absent": 0, "sessions": 0} for kind in types}
    for row in rows:
        key = row["_id"]
        stats = result[key["type"]]
        stats["present"] += row["present"]
        stats["absent"] += row["absent"]
        stats["sessions"] += int(bool(key.get("session")))
    for stats in result.values():
        total = stats["present"] + stats["absent"]
        percent = stats["present"] / total * 100 if total else 0
        stats["percentage"] = round(percent, 2) if overall else round(percent)
        if not overall:
            stats.pop("sessions")
            stats["total"] = total
    return result


def uniform_list_projection(summary):
    if not summary:
        return {"_id": 0}
    # The list uses only the cover image, description, category and stock.
    # Other photos and components remain in the full detail endpoint.
    return {
        "_id": 0, "catalog_id": 1, "name": 1, "category": 1, "description": 1,
        "images": {"$slice": 1}, "active": 1, "display_order": 1,
        "price": 1, "currency": 1, "is_mandatory": 1,
    }


STOCK_FIELDS = ("total_quantity", "available_quantity", "assigned_quantity",
                "repair_quantity", "damaged_quantity")


async def populate_uniform_stats(catalog, inventory):
    if not catalog:
        return catalog
    ids = [item["catalog_id"] for item in catalog]
    totals = {key: dict.fromkeys(STOCK_FIELDS, 0) for key in ids}
    projection = {"_id": 0, "catalog_id": 1, **dict.fromkeys(STOCK_FIELDS, 1)}
    async for row in inventory.find({"catalog_id": {"$in": ids}}, projection):
        current = totals[row["catalog_id"]]
        for field in STOCK_FIELDS:
            current[field] += int(row.get(field, 0) or 0)
    for item in catalog:
        current = totals[item["catalog_id"]]
        item["stats"] = {
            "total": current["total_quantity"],
            "available": current["available_quantity"],
            "assigned": current["assigned_quantity"],
            "not_usable": current["repair_quantity"] + current["damaged_quantity"],
        }
    return catalog


class ReadCompressionMiddleware:
    """Compress only known image-heavy GET responses, never login or QR tokens."""

    def __init__(self, app):
        self.app = app
        self.gzip = GZipMiddleware(app, minimum_size=2048, compresslevel=3)

    async def __call__(self, scope, receive, send):
        path = scope.get("path", "")
        eligible = scope.get("method") == "GET" and (
            path in {"/api/attendance/members", "/api/members-directory", "/api/users",
                     "/api/inventory", "/api/uniforms/catalog"}
            or path.startswith("/api/uniforms/catalog/")
        )
        await (self.gzip if scope["type"] == "http" and eligible else self.app)(
            scope, receive, send
        )


class RequestTimingMiddleware:
    """Log slow requests by route pattern, not raw URL, credentials or payloads."""

    def __init__(self, app):
        self.app = app
        self.sample_wall = time.monotonic()
        self.sample_cpu = time.process_time()

    def sample_process(self):
        # Sample only on real traffic, at most once a minute per worker.
        # One logical CPU is 100%; this is not the instance quota percentage.
        now = time.monotonic()
        elapsed = now - self.sample_wall
        if elapsed < 60:
            return
        cpu = time.process_time()
        cpu_percent = (cpu - self.sample_cpu) / elapsed * 100
        self.sample_wall, self.sample_cpu = now, cpu
        rss = "unavailable"
        try:
            for line in Path("/proc/self/status").read_text().splitlines():
                if line.startswith("VmRSS:"):
                    rss = f"{int(line.split()[1]) / 1024:.1f}"
                    break
        except (OSError, ValueError, IndexError):
            pass
        log.info("api_process cpu_pct_one_core=%.1f rss_mb=%s interval_s=%.0f",
                 cpu_percent, rss, elapsed)

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        start = time.perf_counter()
        status = 500
        size = 0

        async def measure(message):
            nonlocal status, size
            if message["type"] == "http.response.start":
                status = message["status"]
            elif message["type"] == "http.response.body":
                size += len(message.get("body", b""))
            await send(message)

        try:
            await self.app(scope, receive, measure)
        finally:
            elapsed = (time.perf_counter() - start) * 1000
            if elapsed >= 400 or size >= 256 * 1024 or status >= 500:
                route = getattr(scope.get("route"), "path", "<unmatched>")
                log.info("api_perf method=%s route=%s status=%s duration_ms=%.0f bytes=%d",
                         scope.get("method"), route, status, elapsed, size)
            self.sample_process()
