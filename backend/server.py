from fastapi import (
    FastAPI,
    APIRouter,
    HTTPException,
    Cookie,
    Response,
    Request,
    Depends,
    Query,
)
from fastapi.responses import FileResponse, StreamingResponse
from exports.attendance_export import generate_attendance_excel
from exports.fees_export import generate_fees_excel
from announcements import create_announcements_router, ensure_announcement_indexes
from learning_centre import create_learning_router
from achievements import create_achievement_router
from birthdays import birthday_notifications_enabled, birthday_worker
from identity_cards import create_identity_router
from app_releases import create_app_release_router
from app_release_notifications import app_release_notification_worker
from notification_navigation import (
    create_notification_navigation_router, push_preview, push_routing_data,
)
import asyncio
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
from dotenv import load_dotenv
from starlette.middleware.cors import CORSMiddleware
from motor.motor_asyncio import AsyncIOMotorClient
import os
import logging
from pathlib import Path
from pydantic import BaseModel, Field
from typing import List, Optional
import uuid
import hashlib
import json
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError
from datetime import datetime, timezone, timedelta
import bcrypt
import requests
import secrets
import re
import hmac
import base64
import binascii

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")
# MongoDB connection
mongo_url = os.environ["MONGO_URL"]
client = AsyncIOMotorClient(mongo_url)
db = client[os.environ["DB_NAME"]]
# Create the main app without a prefix
app = FastAPI()
# Create a router with the /api prefix
api_router = APIRouter(prefix="/api")
# Configure logging
logging.basicConfig(
    level=logging.INFO, format="%(asctime)s - %(name)s - %(levelname)s - %(message)s"
)
logger = logging.getLogger(__name__)


# ============= MODELS =============
class UserPermissions(BaseModel):
    attendance: bool = False
    inventory: bool = False
    fees: bool = False
    uniforms: bool = False
    members: bool = False


class User(BaseModel):
    user_id: str
    username: str
    its_no: Optional[str] = None
    name: str
    phone: Optional[str] = None
    email_id: Optional[str] = None
    picture: Optional[str] = None
    age: Optional[str] = None
    birth_date: Optional[str] = None
    parent_contact: Optional[str] = None
    full_address: Optional[str] = None
    instrument: Optional[str] = None
    joining_year: Optional[str] = None
    role: str = "member"
    permissions: UserPermissions = Field(default_factory=UserPermissions)
    tag: Optional[str] = None
    badge: Optional[str] = None
    notifications_enabled: bool = True
    privacy_mode: bool = True
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class UserSession(BaseModel):
    user_id: str
    session_token: str
    expires_at: datetime
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class AttendanceRecord(BaseModel):
    attendance_id: str = Field(default_factory=lambda: f"att_{uuid.uuid4().hex[:12]}")
    session_id: Optional[str] = None
    user_id: str
    attendance_type: str
    event_name: Optional[str] = None
    date: str
    status: str
    marked_by: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class AttendanceSession(BaseModel):
    session_id: str = Field(default_factory=lambda: f"session_{uuid.uuid4().hex[:12]}")
    attendance_type: str
    event_name: Optional[str] = None
    date: str
    created_by: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class SavePushTokenRequest(BaseModel):
    expo_push_token: str


def push_notifications_enabled():
    # Enable only on the backend that is ready to send native pushes.
    return os.getenv("PUSH_NOTIFICATIONS_ENABLED", "false").strip().lower() == "true"


class NotificationRecord(BaseModel):
    notification_id: str = Field(
        default_factory=lambda: f"notif_{uuid.uuid4().hex[:12]}"
    )
    user_id: str
    title: str
    message: str
    is_read: bool = False
    announcement_id: Optional[str] = None
    attendance_id: Optional[str] = None
    push_status: str = Field(
        default_factory=lambda: (
            "pending" if push_notifications_enabled() else "disabled"
        )
    )
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class FeeRecord(BaseModel):
    fee_id: str = Field(default_factory=lambda: f"fee_{uuid.uuid4().hex[:12]}")
    user_id: str
    month: str
    amount: float
    status: str
    paid_date: Optional[str] = None

    updated_by: Optional[str] = None
    verified_by: Optional[str] = None
    verified_by_name: Optional[str] = None
    verified_at: Optional[datetime] = None

    # Soft deletion
    is_deleted: bool = False
    deleted_by: Optional[str] = None
    deleted_at: Optional[datetime] = None
    deletion_reason: Optional[str] = None

    # Correction history
    audit_history: List[dict] = Field(default_factory=list)

    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# ============================================================
# UNIFORM MODELS
# ============================================================
class UniformComponent(BaseModel):
    component_id: str = Field(
        default_factory=lambda: f"component_{uuid.uuid4().hex[:12]}"
    )
    name: str
    description: Optional[str] = None
    image: Optional[str] = None
    # Example:
    # ["XS", "S", "M", "L", "XL"]
    available_sizes: List[str] = Field(default_factory=list)
    # Whether this component must be given for a complete uniform
    is_mandatory: bool = True
    display_order: int = 0


class UniformCatalog(BaseModel):
    catalog_id: str = Field(default_factory=lambda: f"cat_{uuid.uuid4().hex[:12]}")
    # Example: BLUE BLAZER UNIFORM
    name: str
    category: str
    description: Optional[str] = None
    guide: Optional[str] = None
    # Package-level images
    images: List[str] = Field(default_factory=list)
    # Components inside this uniform package
    components: List[UniformComponent] = Field(default_factory=list)
    # Package price
    price: float = 0
    currency: str = "INR"
    # Overall package mandatory status
    is_mandatory: bool = True
    display_order: int = 0
    active: bool = True
    created_by: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CreateUniformCatalogRequest(BaseModel):
    name: str
    category: str
    description: Optional[str] = None
    guide: Optional[str] = None
    images: List[str] = Field(default_factory=list)
    components: List[UniformComponent] = Field(default_factory=list)
    price: float = 0
    currency: str = "INR"
    is_mandatory: bool = True
    display_order: int = 0


class UpdateUniformCatalogRequest(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    description: Optional[str] = None
    guide: Optional[str] = None
    images: Optional[List[str]] = None
    components: Optional[List[UniformComponent]] = None
    price: Optional[float] = None
    currency: Optional[str] = None
    is_mandatory: Optional[bool] = None
    display_order: Optional[int] = None
    active: Optional[bool] = None


# ============================================================
# UNIFORM INVENTORY
# ============================================================
class CreateUniformInventoryRequest(BaseModel):
    catalog_id: str
    component_id: str
    size: str
    total_quantity: int = Field(ge=0)
    purchase_price: float = Field(ge=0)
    supplier: Optional[str] = None
    purchase_date: str
    notes: Optional[str] = None
    minimum_stock: int = Field(default=5, ge=0)


class UpdateUniformInventoryRequest(BaseModel):
    purchase_price: Optional[float] = Field(default=None, ge=0)
    supplier: Optional[str] = None
    purchase_date: Optional[str] = None
    notes: Optional[str] = None
    minimum_stock: Optional[int] = Field(default=None, ge=0)
    total_quantity: Optional[int] = Field(default=None, ge=0)


class UniformInventory(BaseModel):
    inventory_id: str = Field(default_factory=lambda: f"inv_{uuid.uuid4().hex[:12]}")
    catalog_id: str
    component_id: str
    size: str
    total_quantity: int = 0
    available_quantity: int = 0
    assigned_quantity: int = 0
    repair_quantity: int = 0
    damaged_quantity: int = 0
    minimum_stock: int = 5
    purchase_price: float = 0
    supplier: Optional[str] = None
    purchase_date: str
    notes: Optional[str] = None
    created_by: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# ============================================================
# MEMBER UNIFORM ASSIGNMENT
# ============================================================
class UniformAssignmentComponent(BaseModel):
    component_id: str
    inventory_id: Optional[str] = None
    component_name: str
    size: Optional[str] = None
    assigned: bool = False
    quantity: int = Field(default=0, ge=0)
    paid: bool = False
    condition_given: str = "new"
    condition_returned: Optional[str] = None
    status: str = "pending"
    # pending
    # assigned
    # repair
    # returned
    # lost
    # damaged


class MemberUniform(BaseModel):
    assignment_id: str = Field(
        default_factory=lambda: f"assign_{uuid.uuid4().hex[:12]}"
    )
    user_id: str
    catalog_id: str
    uniform_name: str
    components: List[UniformAssignmentComponent] = Field(default_factory=list)
    # complete / partial / pending / returned
    assignment_status: str = "pending"
    # Overall payment status
    # paid / unpaid / partial
    payment_status: str = "unpaid"
    member_notes: Optional[str] = None
    assigned_date: str
    return_date: Optional[str] = None
    assigned_by: str
    remarks: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class AssignUniformComponentRequest(BaseModel):
    component_id: str
    inventory_id: str
    size: Optional[str] = None
    assigned: bool = False
    quantity: int = Field(default=1, ge=1)
    paid: bool = False
    condition_given: str = "new"


class AssignUniformRequest(BaseModel):
    user_id: str
    catalog_id: str
    components: List[AssignUniformComponentRequest]
    assigned_date: str
    member_notes: Optional[str] = None
    remarks: Optional[str] = None


class UpdateMyUniformComponentRequest(BaseModel):
    component_id: str
    assigned: bool


class UpdateMyUniformRequest(BaseModel):
    components: List[UpdateMyUniformComponentRequest]
    remarks: Optional[str] = None


class ReturnUniformComponentRequest(BaseModel):
    component_id: str
    condition_returned: str


class ReturnUniformRequest(BaseModel):
    components: List[ReturnUniformComponentRequest]
    return_date: str
    remarks: Optional[str] = None


# ============================================================
# REPAIR
# ============================================================
class CreateRepairRequest(BaseModel):
    assignment_id: str
    component_id: str
    issue: str
    description: Optional[str] = None
    priority: str = "Medium"


class UpdateRepairRequest(BaseModel):
    status: str
    repair_cost: Optional[float] = Field(default=0, ge=0)
    remarks: Optional[str] = None
    completed_date: Optional[str] = None
    resolution_message: Optional[str] = None


class UniformRepair(BaseModel):
    repair_id: str = Field(default_factory=lambda: f"repair_{uuid.uuid4().hex[:12]}")
    assignment_id: str
    catalog_id: str
    component_id: str
    inventory_id: str
    user_id: str
    issue: str
    description: Optional[str] = None
    priority: str = "medium"
    status: str = "pending"
    repair_cost: Optional[float] = None
    vendor: Optional[str] = None
    completed_by: Optional[str] = None
    expected_completion: Optional[str] = None
    completed_date: Optional[str] = None
    notes: Optional[str] = None
    resolution_message: Optional[str] = None
    created_by: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# ============================================================
# PURCHASE
# ============================================================
class UniformPurchase(BaseModel):
    purchase_id: str = Field(default_factory=lambda: f"pur_{uuid.uuid4().hex[:12]}")
    catalog_id: str
    component_id: str
    inventory_id: str
    size: str
    quantity: int = Field(ge=1)
    price_per_item: float = Field(ge=0)
    total_price: float = Field(ge=0)
    supplier: str
    invoice_no: Optional[str] = None
    invoice_image: Optional[str] = None
    purchase_date: str
    purchased_by: Optional[str] = None
    notes: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# Request/Response Models
class SignupRequest(BaseModel):
    its_no: str
    password: str
    name: str
    phone: str
    email_id: str
    security_question: Optional[str] = None
    security_answer: Optional[str] = None


class LoginRequest(BaseModel):
    username: str
    password: str


class ForgotPasswordRequest(BaseModel):
    username: str
    security_answer: str
    new_password: str


class UpdateProfileRequest(BaseModel):
    its_no: Optional[str] = None
    name: Optional[str] = None
    phone: Optional[str] = None
    picture: Optional[str] = None
    email_id: Optional[str] = None
    age: Optional[str] = None
    birth_date: Optional[str] = None
    parent_contact: Optional[str] = None
    full_address: Optional[str] = None
    instrument: Optional[str] = None
    joining_year: Optional[str] = None


class MarkAttendanceRequest(BaseModel):
    user_id: str
    attendance_type: str
    event_name: Optional[str] = None
    date: str
    status: str


class BulkAttendanceItem(BaseModel):
    user_id: str
    status: str


class BulkAttendanceRequest(BaseModel):
    submission_id: Optional[str] = None
    attendance_type: str
    event_name: Optional[str] = None
    date: str
    records: List[BulkAttendanceItem]


class UpdateAttendanceItem(BaseModel):
    attendance_id: str
    status: str


class UpdateAttendanceSessionRequest(BaseModel):
    records: List[UpdateAttendanceItem]


class UpdateFeeRequest(BaseModel):
    user_id: str
    month: str
    amount: float
    status: str
    paid_date: Optional[str] = None


class BulkMarkFeesPaidRequest(BaseModel):
    user_id: str
    months: List[str]
    paid_date: str


class FeeCorrectionRequest(BaseModel):
    action: str
    reason: str = Field(min_length=5, max_length=500)
    paid_date: Optional[str] = None


class FeeDeleteRequest(BaseModel):
    reason: str = Field(min_length=5, max_length=500)


class FeeRestoreRequest(BaseModel):
    reason: str = Field(min_length=5, max_length=500)


class FeeSettingsRequest(BaseModel):
    monthly_amount: float = Field(gt=0, allow_inf_nan=False)
    billing_start_month: Optional[str] = None
    bank_name: Optional[str] = None
    account_name: Optional[str] = None
    account_number: Optional[str] = None
    ifsc_code: Optional[str] = None
    upi_id: Optional[str] = None
    qr_image_url: Optional[str] = None
    admin_whatsapp: Optional[str] = None


class CreateInventoryRequest(BaseModel):
    name: str
    quantity: int
    condition: Optional[str] = None


class UpdateInventoryRequest(BaseModel):
    name: Optional[str] = None
    quantity: Optional[int] = None
    condition: Optional[str] = None


# ============================================================
# GENERAL INVENTORY - INSTRUMENTS / OTHERS
# ============================================================


class InventoryItem(BaseModel):
    item_id: str = Field(default_factory=lambda: f"item_{uuid.uuid4().hex[:12]}")
    name: str
    category: str  # instrument / other
    description: Optional[str] = None
    images: List[str] = Field(default_factory=list)

    total_quantity: int = Field(default=0, ge=0)
    available_quantity: int = Field(default=0, ge=0)
    assigned_quantity: int = Field(default=0, ge=0)
    repair_quantity: int = Field(default=0, ge=0)
    not_usable_quantity: int = Field(default=0, ge=0)

    condition: str = "good"
    active: bool = True

    created_by: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CreateInventoryItemRequest(BaseModel):
    name: str
    category: str
    description: Optional[str] = None
    images: List[str] = Field(default_factory=list)

    total_quantity: int = Field(default=0, ge=0, strict=True)
    condition: str = "good"


class UpdateInventoryItemRequest(BaseModel):
    name: Optional[str] = None
    category: Optional[str] = None
    description: Optional[str] = None
    images: Optional[List[str]] = None

    total_quantity: Optional[int] = Field(
        default=None,
        ge=0,
        strict=True,
    )

    condition: Optional[str] = None
    active: Optional[bool] = None


class InventoryAssignment(BaseModel):
    assignment_id: str = Field(default_factory=lambda: f"ia_{uuid.uuid4().hex[:12]}")
    item_id: str
    user_id: str
    quantity: int = Field(default=1, ge=1)
    status: str = "assigned"
    assigned_by: str
    assigned_date: str
    remarks: Optional[str] = None

    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class AssignInventoryItemRequest(BaseModel):
    user_id: str
    quantity: int = Field(default=1, ge=1, strict=True)
    assigned_date: str
    remarks: Optional[str] = None


class UpdateMyInventoryAssignmentRequest(BaseModel):
    quantity: int = Field(default=1, ge=1)
    remarks: Optional[str] = None


class AssignTagRequest(BaseModel):
    user_id: str
    tag: str


class PositionTag(BaseModel):
    tag_id: str = Field(default_factory=lambda: f"tag_{uuid.uuid4().hex[:12]}")
    name: str
    value: str
    color: str = "#5B4FCE"
    active: bool = True
    created_by: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CreatePositionTagRequest(BaseModel):
    name: str
    color: str = "#5B4FCE"


class UpdatePositionTagRequest(BaseModel):
    name: Optional[str] = None
    color: Optional[str] = None
    active: Optional[bool] = None


class AssignBadgeRequest(BaseModel):
    user_id: str
    badge: str  # bronze, silver, gold


class UpdatePermissionsRequest(BaseModel):
    user_id: str
    permissions: UserPermissions


class ChangePasswordRequest(BaseModel):
    old_password: str
    new_password: str


class UpdateSettingsPreferencesRequest(BaseModel):
    notifications_enabled: Optional[bool] = None
    privacy_mode: Optional[bool] = None


class SimpleResetPasswordRequest(BaseModel):
    username: str
    new_password: str
    confirm_password: str


class ResetPasswordRequest(BaseModel):
    user_id: str
    new_password: str


class SendOTPRequest(BaseModel):
    username: str


class VerifyOTPRequest(BaseModel):
    username: str
    otp: str


class CompleteResetPasswordRequest(BaseModel):
    username: str
    otp: str
    new_password: str


class PasswordResetOTP(BaseModel):
    otp_id: str = Field(default_factory=lambda: f"otp_{uuid.uuid4().hex[:12]}")
    user_id: str
    email: str
    otp: str
    expires_at: datetime
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


# ============================================================
# ABOUT BAND
# ============================================================


class AboutSettings(BaseModel):
    settings_id: str = Field(default_factory=lambda: "about_main")

    band_name: str = "Vajihi Scout Mumbra"
    band_subtitle: str = "BGMM - Long Live His Holiness"
    band_description: str = (
        "A pioneering band dedicated to musical excellence, "
        "discipline and community service."
    )

    established_year: str = "2002"
    years_completed: str = "20+"
    instruments_count: str = "15"
    marches_count: str = "35"
    uniforms_count: str = "8"
    active_members: str = "62"
    leadership_positions: str = "8"
    awards_achievements: str = "50+"
    important_events: str = "120+"

    # Social media
    instagram_id: str = ""
    instagram_link: str = ""

    whatsapp_number: str = ""
    whatsapp_link: str = ""

    youtube_id: str = ""
    youtube_link: str = ""

    updated_by: Optional[str] = None
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class UpdateAboutSettingsRequest(BaseModel):
    band_name: Optional[str] = None
    band_subtitle: Optional[str] = None
    band_description: Optional[str] = None

    established_year: Optional[str] = None
    years_completed: Optional[str] = None
    instruments_count: Optional[str] = None
    marches_count: Optional[str] = None
    uniforms_count: Optional[str] = None
    active_members: Optional[str] = None
    leadership_positions: Optional[str] = None
    awards_achievements: Optional[str] = None
    important_events: Optional[str] = None
    instagram_id: Optional[str] = None
    instagram_link: Optional[str] = None

    whatsapp_number: Optional[str] = None
    whatsapp_link: Optional[str] = None

    youtube_id: Optional[str] = None
    youtube_link: Optional[str] = None


class AboutContent(BaseModel):
    content_id: str = Field(default_factory=lambda: f"about_{uuid.uuid4().hex[:12]}")

    section_type: str
    title: str
    subtitle: Optional[str] = None

    content: Optional[str] = None

    # Used for structured sections such as
    # instruments, uniforms, positions, rules, penalties.
    details: Optional[dict] = None

    image: Optional[str] = None

    display_order: int = 0
    active: bool = True

    created_by: str
    created_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))
    updated_at: datetime = Field(default_factory=lambda: datetime.now(timezone.utc))


class CreateAboutContentRequest(BaseModel):
    section_type: str
    title: str
    subtitle: Optional[str] = None
    content: Optional[str] = None
    details: Optional[dict] = None
    image: Optional[str] = None
    display_order: int = 0


class UpdateAboutContentRequest(BaseModel):
    section_type: Optional[str] = None
    title: Optional[str] = None
    subtitle: Optional[str] = None
    content: Optional[str] = None
    details: Optional[dict] = None
    image: Optional[str] = None
    display_order: Optional[int] = None
    active: Optional[bool] = None


# Allowed About sections used by the mobile app.
ABOUT_SECTION_TYPES = {
    "history",
    "instruments",
    "uniforms",
    "positions",
    "rules",
    "penalties",
}


# ============= NOTIFICATION HELPERS =============
async def send_push_notification(
    expo_push_token, title, *, user_id, session_key, announcement_id=None, body=None,
    notification_id=None, app_update=False,
):
    """Return the Expo handoff result, not a promise of device delivery."""
    try:
        response = await asyncio.to_thread(
            requests.post,
            "https://exp.host/--/api/v2/push/send",
            headers={
                "Accept": "application/json",
                "Accept-Encoding": "gzip, deflate",
                "Content-Type": "application/json",
            },
            json={
                "to": expo_push_token,
                "title": title,
                "body": body if body else "Open Vajihi Scout to view details.",
                "sound": "default",
                "priority": "high",
                "channelId": "default",
                "ttl": 3600,
                "data": push_routing_data(notification_id, announcement_id, app_update=app_update),
            },
            timeout=10,
        )
        if not response.ok:
            logger.warning("Expo push request failed: HTTP %s", response.status_code)
            return "failed"
        tickets = response.json().get("data", [])
        if isinstance(tickets, dict):
            tickets = [tickets]
        if len(tickets) != 1:
            logger.warning("Expo returned an unexpected push ticket response")
            return "unknown"
        ticket = tickets[0]
        if ticket.get("status") == "ok":
            logger.info("Push accepted by Expo. Ticket ID: %s", ticket.get("id"))
            return "accepted"
        error = (ticket.get("details") or {}).get("error", "UnknownError")
        logger.warning("Expo push rejected: %s", error)
        if error == "DeviceNotRegistered":
            await db.users.update_one(
                {
                    "user_id": user_id,
                    "expo_push_token": expo_push_token,
                    "expo_push_session_key": session_key,
                },
                {
                    "$set": {"expo_push_token": None},
                    "$unset": {"expo_push_session_key": ""},
                },
            )
        return "failed"
    except Exception as error:
        # A timeout can occur after Expo accepted the request. Do not blindly
        # resend an ambiguous handoff and risk duplicate notifications.
        logger.warning("Push handoff uncertain: %s", type(error).__name__)
        return "unknown"


def manager_audience(permission, *, member_id=None):
    recipients = [
        {"role": "admin"},
        {f"permissions.{permission}": True},
    ]
    if member_id:
        recipients.append({"user_id": member_id})
    return {"$or": recipients}


async def queue_notifications(
    title,
    message,
    audience,
    *,
    session=None,
    push=True,
    announcement_id=None,
    notification_kind=None,
    attendance_id=None,
):
    """Save one record per existing recipient. Transaction callers pass session."""
    users = await db.users.find(
        audience, {"_id": 0, "user_id": 1}, session=session
    ).to_list(None)
    user_ids = {user["user_id"] for user in users}
    records = []
    for user_id in sorted(user_ids):
        notice = NotificationRecord(
            user_id=user_id,
            title=title,
            message=message,
            announcement_id=announcement_id,
            attendance_id=attendance_id,
        )
        if not push:
            notice.push_status = "disabled"
        record = notice.model_dump()
        if notification_kind is not None:
            record["notification_kind"] = notification_kind
        records.append(record)
    if records:
        await db.notifications.insert_many(records, session=session)


async def queue_member_notice(user_id, title, message, *, session=None, push=True):
    await queue_notifications(
        title, message, {"user_id": user_id}, session=session, push=push
    )


async def notify_after_commit(title, message, audience, *, push=True, attendance_id=None):
    # Do not report a successful nontransactional mutation as failed merely
    # because saving a notification later encounters a database error.
    try:
        await queue_notifications(title, message, audience, push=push, attendance_id=attendance_id)
    except Exception:
        logger.exception("Notification creation failed after business operation")


async def notify_all_users(title: str, message: str):
    await queue_notifications(title, message, {})


async def active_push_registration(user_id):
    user = await db.users.find_one(
        {"user_id": user_id, "notifications_enabled": {"$ne": False}},
        {
            "_id": 0,
            "expo_push_token": 1,
            "expo_push_session_key": 1,
            "privacy_mode": 1,
        },
    )
    if not user:
        return None
    token = user.get("expo_push_token")
    key = user.get("expo_push_session_key")
    if not isinstance(token, str) or not isinstance(key, str):
        return None
    # New registrations are bound to a live login session. Legacy, revoked
    # and expired sessions must not receive notifications.
    sessions = await db.user_sessions.find(
        {"user_id": user_id, "expires_at": {"$gt": datetime.now(timezone.utc)}},
        {"_id": 0, "session_token": 1},
    ).to_list(None)
    if not any(
        hmac.compare_digest(
            hashlib.sha256(row["session_token"].encode()).hexdigest(), key
        )
        for row in sessions
        if isinstance(row.get("session_token"), str)
    ):
        return None
    # Recheck the account after the session lookup (logout or account switch).
    return await db.users.find_one(
        {
            "user_id": user_id,
            "notifications_enabled": {"$ne": False},
            "expo_push_token": token,
            "expo_push_session_key": key,
        },
        {"_id": 0, "expo_push_token": 1, "expo_push_session_key": 1, "privacy_mode": 1},
    )


async def dispatch_one_push():
    # Never replay old notifications (which have no push_status).
    # One atomic claim per record also works with multiple backend workers.
    now = datetime.now(timezone.utc)
    row = await db.notifications.find_one_and_update(
        {"push_status": "pending", "created_at": {"$gte": now - timedelta(hours=1)}},
        {"$set": {"push_status": "sending", "push_attempted_at": now}},
        sort=[("created_at", 1)],
        return_document=ReturnDocument.AFTER,
    )
    if not row:
        return False
    status = "skipped"
    try:
        announcement_id = row.get("announcement_id")
        announcement_active = not announcement_id or await db.announcements.find_one(
            {"_id": announcement_id, "is_deleted": False}, {"_id": 1}
        )
        user = (
            await active_push_registration(row["user_id"])
            if announcement_active
            else None
        )
        if user:
            title, body = push_preview(row, user.get("privacy_mode"))
            status = await send_push_notification(
                user["expo_push_token"],
                title,
                user_id=row["user_id"],
                session_key=user["expo_push_session_key"],
                announcement_id=announcement_id,
                notification_id=row.get("notification_id"),
                app_update=row.get("notification_kind") == "app_release",
                body=body,
            )
    except Exception as error:
        status = "unknown"
        logger.warning("Notification dispatch failed: %s", type(error).__name__)
    await db.notifications.update_one(
        {"_id": row["_id"], "push_status": "sending"},
        {"$set": {"push_status": status}},
    )
    return True


async def notification_worker():
    logger.info("Native push notification worker started")
    while True:
        try:
            # Pending records outside the one-hour delivery window stay in
            # the app's existing notification history, but are not pushed.
            await db.notifications.update_many(
                {
                    "push_status": "pending",
                    "created_at": {
                        "$lt": datetime.now(timezone.utc) - timedelta(hours=1)
                    },
                },
                {"$set": {"push_status": "expired"}},
            )
            if not await dispatch_one_push():
                await asyncio.sleep(3)
            else:
                await asyncio.sleep(0)
        except asyncio.CancelledError:
            raise
        except Exception as error:
            logger.warning("Notification worker unavailable: %s", type(error).__name__)
            await asyncio.sleep(5)


async def cleanup_old_notifications():
    twelve_hours_ago = datetime.now(timezone.utc) - timedelta(hours=12)
    result = await db.notifications.delete_many(
        {"created_at": {"$lt": twelve_hours_ago}}
    )
    logger.info(f"Deleted {result.deleted_count} old notifications")


async def send_email(
    to_email: str,
    subject: str,
    body: str,
    html: Optional[str] = None,
):
    def deliver():
        sender = os.getenv("GMAIL_SENDER_EMAIL", "").strip()
        client_id = os.getenv("GMAIL_CLIENT_ID", "").strip()
        client_secret = os.getenv("GMAIL_CLIENT_SECRET", "").strip()
        refresh_token = os.getenv("GMAIL_REFRESH_TOKEN", "").strip()

        if not all([sender, client_id, client_secret, refresh_token]):
            logger.error("Gmail API configuration missing")
            return False

        # Obtain a fresh access token automatically
        token_response = requests.post(
            "https://oauth2.googleapis.com/token",
            data={
                "client_id": client_id,
                "client_secret": client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
            timeout=(5, 8),
            allow_redirects=False,
        )

        if token_response.status_code != 200:
            logger.error(
                "Gmail OAuth refresh failed: HTTP %s",
                token_response.status_code,
            )
            return False

        access_token = token_response.json().get("access_token")

        if not access_token:
            logger.error("Gmail access token unavailable")
            return False

        # Preserve existing plain text and HTML email design
        message = MIMEMultipart("alternative")
        message["From"] = sender
        message["To"] = to_email
        message["Subject"] = subject

        message.attach(MIMEText(body, "plain", "utf-8"))

        if html:
            message.attach(MIMEText(html, "html", "utf-8"))

        raw_message = base64.urlsafe_b64encode(message.as_bytes()).decode("utf-8")

        # Send using Gmail API over HTTPS
        response = requests.post(
            "https://gmail.googleapis.com/gmail/v1/users/me/messages/send",
            headers={
                "Authorization": f"Bearer {access_token}",
                "Content-Type": "application/json",
            },
            json={"raw": raw_message},
            timeout=(5, 8),
            allow_redirects=False,
        )

        if response.status_code != 200:
            logger.error(
                "Gmail API delivery failed: HTTP %s",
                response.status_code,
            )
            return False

        if not response.json().get("id"):
            logger.error("Gmail API response missing message ID")
            return False

        logger.info("Email successfully accepted by Gmail API")
        return True

    try:
        return await asyncio.to_thread(deliver)

    except Exception as e:
        logger.error("Email delivery failed: %s", type(e).__name__)
        return False


async def send_reset_otp_email(
    recipient_email: str,
    otp: str,
):
    subject = "Vajihi Scout Mumbra | Password Reset OTP"
    body = f"Your verification code is {otp}. It expires in 10 minutes. Do not share it. If you did not request this, ignore this email.\nVajihi Scout Mumbra"
    html = f"""<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;border:1px solid #ddd;border-radius:12px;overflow:hidden">
    <div style="background:#2B145A;color:#F8D57E;padding:24px;text-align:center"><h2>Vajihi Scout Mumbra</h2></div>
    <div style="padding:24px;color:#222"><h2>Password reset</h2><p>Your verification code is:</p>
    <p style="font-size:32px;letter-spacing:8px;text-align:center;background:#f3f0ff;padding:20px;color:#2B145A"><strong>{otp}</strong></p>
    <p>This code expires in 10 minutes. Never share it with anyone.</p><p>If you did not request a password reset, ignore this email.</p></div></div>"""
    return await send_email(recipient_email, subject, body, html)


# ============= AUTHENTICATION HELPERS =============
def hash_password(password: str) -> str:
    """Hash a password using bcrypt"""
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, hashed: str) -> bool:
    """Verify a password against a hash"""
    return bcrypt.checkpw(password.encode("utf-8"), hashed.encode("utf-8"))


# ============= PROFILE COMPLETION HELPERS =============
def profile_text(value):
    return value.strip() if isinstance(value, str) else ""


def valid_profile_photo(value):
    # The existing app saves uploads as image data URLs, at most 4M base64 chars.
    if not isinstance(value, str) or len(value) > 4_000_100:
        return False
    match = re.fullmatch(
        r"data:image/(?:jpeg|jpg|png|webp|gif|heic|heif);base64,(.+)",
        value,
        flags=re.IGNORECASE,
    )
    if not match or len(match.group(1)) > 4_000_000:
        return False
    try:
        data = base64.b64decode(match.group(1), validate=True)
    except (ValueError, binascii.Error):
        return False
    # Basic image signature check; this does not identify the person in a photo.
    return (
        data.startswith(b"\xff\xd8\xff")
        or data.startswith(b"\x89PNG\r\n\x1a\n")
        or data.startswith((b"GIF87a", b"GIF89a"))
        or (data.startswith(b"RIFF") and data[8:12] == b"WEBP")
        or (
            len(data) >= 12
            and data[4:8] == b"ftyp"
            and data[8:12] in (b"heic", b"heix", b"hevc", b"hevx", b"mif1", b"msf1")
        )
    )


def full_address_issue(value, *, required):
    address = profile_text(value)
    if not address:
        return "Enter your full residential address" if required else None
    if not 12 <= len(address) <= 500:
        return "Enter a full address between 12 and 500 characters"
    if not re.search(r"(?<![0-9])[1-9][0-9]{5}(?![0-9])", address):
        return "Include a valid six-digit Indian PIN code in your address"
    return None


def get_profile_issues(profile: dict, *, require_member_address=False) -> list[str]:
    issues = []
    is_admin = profile.get("role") == "admin"
    text = lambda key: profile_text(profile.get(key))
    today = datetime.now(timezone(timedelta(hours=5, minutes=30))).date()

    if is_admin:
        if not text("username"):
            issues.append("Admin username is missing")
    elif not re.fullmatch(r"[0-9]{8}", text("its_no")):
        issues.append("ITS number must be exactly 8 digits")

    if not text("name") or len(text("name")) > 120:
        issues.append("Enter your full name (maximum 120 characters)")
    if (
        not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", text("email_id"))
        or len(text("email_id")) > 254
    ):
        issues.append("Enter a valid email address")
    if not re.fullmatch(r"[0-9]{10}", text("phone")):
        issues.append("Phone number must be exactly 10 digits")
    if not valid_profile_photo(profile.get("picture")):
        issues.append(
            "Upload a valid profile photograph (JPEG, PNG or supported image)"
        )

    # Rollout flag: enable after clients containing the address input are ready.
    # A member explicitly submitting an address must supply a valid one even
    # during the rollout. Admin address is optional, but validated if supplied.
    address_required = not is_admin and (
        require_member_address
        or os.getenv("REQUIRE_MEMBER_ADDRESS", "false").strip().lower() == "true"
    )
    address_issue = full_address_issue(
        profile.get("full_address"), required=address_required
    )
    if address_issue:
        issues.append(address_issue)

    # Personal scout details are compulsory for members, optional for the
    # organisation's admin account. If entered for admin, they must be valid.
    if not is_admin or text("age"):
        age = text("age")
        if not re.fullmatch(r"[0-9]{1,3}", age) or not 1 <= int(age) <= 120:
            issues.append("Enter a valid age between 1 and 120")
    if not is_admin or text("birth_date"):
        birth = text("birth_date")
        try:
            if not re.fullmatch(r"[0-9]{2}/[0-9]{2}/[0-9]{4}", birth):
                raise ValueError("Invalid date format")
            dob = datetime.strptime(birth, "%d/%m/%Y").date()
            if dob > today:
                raise ValueError("Future birth date")
        except ValueError:
            issues.append("Enter a valid birth date (DD/MM/YYYY)")
    if not is_admin or text("parent_contact"):
        if not re.fullmatch(r"[0-9]{10}", text("parent_contact")):
            issues.append("Parent contact must be exactly 10 digits")
    if not is_admin or text("instrument"):
        if not text("instrument") or len(text("instrument")) > 100:
            issues.append("Enter your instrument (maximum 100 characters)")
    if not is_admin or text("joining_year"):
        year = text("joining_year")
        if not re.fullmatch(r"[0-9]{4}", year) or not 1900 <= int(year) <= today.year:
            issues.append("Enter a valid four-digit joining year")

    return issues


def profile_response(user: User) -> dict:
    data = user.model_dump()
    issues = get_profile_issues(data)
    return {**data, "profile_complete": not issues, "profile_issues": issues}


async def get_current_user(
    request: Request, session_token: Optional[str] = Cookie(None)
) -> User:
    """Get current authenticated user from session_token cookie or Authorization header"""
    token = session_token
    # Fallback to Authorization header if cookie not present
    if not token:
        auth_header = request.headers.get("Authorization")
        if auth_header and auth_header.startswith("Bearer "):
            token = auth_header.replace("Bearer ", "")
    if not token:
        raise HTTPException(status_code=401, detail="Not authenticated")
    # Find session
    session_doc = await db.user_sessions.find_one({"session_token": token}, {"_id": 0})
    if not session_doc:
        raise HTTPException(status_code=401, detail="Invalid session")
    # Check expiry
    expires_at = session_doc["expires_at"]
    if isinstance(expires_at, str):
        expires_at = datetime.fromisoformat(expires_at)
    if expires_at.tzinfo is None:
        expires_at = expires_at.replace(tzinfo=timezone.utc)
    if expires_at < datetime.now(timezone.utc):
        raise HTTPException(status_code=401, detail="Session expired")
    # Get user
    user_doc = await db.users.find_one(
        {"user_id": session_doc["user_id"]}, {"_id": 0, "password_hash": 0}
    )
    if not user_doc:
        raise HTTPException(status_code=404, detail="User not found")
    user = User(**user_doc)
    # Enable only after updated mobile/web clients have been tested and released.
    if os.getenv("REQUIRE_COMPLETE_PROFILE", "false").strip().lower() == "true":
        allowed = {
            ("GET", "/api/auth/me"),
            ("PUT", "/api/profile"),
            ("POST", "/api/auth/change-password"),
            ("POST", "/api/notifications/register-token"),
        }
        if (request.method, request.url.path.rstrip("/")) not in allowed:
            if get_profile_issues(user.model_dump()):
                raise HTTPException(
                    403, "Complete your profile before using this feature"
                )
    return user


async def require_admin(current_user: User = Depends(get_current_user)) -> User:
    """Require admin role"""
    if current_user.role != "admin":
        raise HTTPException(status_code=403, detail="Admin access required")
    return current_user


async def require_permission(permission_name: str, current_user: User):
    # ADMIN ALWAYS ALLOWED
    if current_user.role == "admin":
        return True
    # CHECK CUSTOM PERMISSIONS
    permissions = current_user.permissions
    # Handle dict permissions
    if isinstance(permissions, dict):
        if permissions.get(permission_name):
            return True
    # Handle Pydantic model permissions
    else:
        if getattr(permissions, permission_name, False):
            return True
    raise HTTPException(
        status_code=403, detail=f"{permission_name} permission required"
    )


# ============= AUTH ENDPOINTS =============
@api_router.get("/auth/test-email")
async def test_email(admin: User = Depends(require_admin)):
    success = await send_email(
        "vajihiscoutmumbra@gmail.com",
        "Vajihi Scout Test",
        "Email system working successfully.",
    )
    return {"success": success}


@api_router.post("/auth/signup")
async def signup(signup_data: SignupRequest):
    """Register a new user"""
    # Check if username already exists
    existing_user = await db.users.find_one(
        {"$or": [{"its_no": signup_data.its_no}, {"username": signup_data.its_no}]}
    )
    if existing_user:
        raise HTTPException(status_code=400, detail="Username already exists")
    # Create new user
    user_id = f"user_{uuid.uuid4().hex[:12]}"
    password_hash = hash_password(signup_data.password)
    # Hash security answer if provided
    security_answer_hash = None
    if signup_data.security_answer:
        security_answer_hash = hash_password(
            signup_data.security_answer.lower().strip()
        )
    # AUTO ADMIN CHECK
    new_user = {
        "user_id": user_id,
        "its_no": signup_data.its_no,
        "username": signup_data.its_no,
        "password_hash": password_hash,
        "name": signup_data.name,
        "phone": signup_data.phone,
        "email_id": signup_data.email_id,
        "picture": None,
        "role": "member",
        "permissions": {
            "attendance": False,
            "inventory": False,
            "fees": False,
            "uniforms": False,
            "members": False,
        },
        "tag": None,
        "expo_push_token": None,
        "security_question": signup_data.security_question,
        "security_answer_hash": security_answer_hash,
        "created_at": datetime.now(timezone.utc),
    }
    await db.users.insert_one(new_user)
    notification = NotificationRecord(
        user_id=user_id,
        title="Welcome",
        push_status="disabled",
        message="Welcome to Vajihi Scout. Your account has been created successfully.",
    )
    await db.notifications.insert_one(notification.dict())
    return {"message": "User created successfully", "user_id": user_id}


@api_router.post("/notifications/register-token")
async def register_push_token(
    data: SavePushTokenRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
):
    expo_token = data.expo_push_token.strip()

    if not (
        expo_token.startswith("ExponentPushToken[")
        or expo_token.startswith("ExpoPushToken[")
    ) or not expo_token.endswith("]"):
        raise HTTPException(
            status_code=400,
            detail="Invalid push token",
        )

    auth_header = request.headers.get("Authorization", "")
    scheme, _, bearer_token = auth_header.partition(" ")

    session_token = (
        bearer_token.strip()
        if scheme.lower() == "bearer"
        else request.cookies.get("session_token")
    )

    if not session_token:
        raise HTTPException(
            status_code=401,
            detail="Session required",
        )

    session = await db.user_sessions.find_one(
        {
            "session_token": session_token,
            "user_id": current_user.user_id,
        }
    )

    if not session:
        raise HTTPException(
            status_code=401,
            detail="Session no longer active",
        )

    session_key = hashlib.sha256(session_token.encode()).hexdigest()

    # Remove this device from any previously used account.
    await db.users.update_many(
        {
            "expo_push_token": expo_token,
            "user_id": {"$ne": current_user.user_id},
        },
        {
            "$set": {"expo_push_token": None},
            "$unset": {"expo_push_session_key": ""},
        },
    )

    await db.users.update_one(
        {"user_id": current_user.user_id},
        {
            "$set": {
                "expo_push_token": expo_token,
                "expo_push_session_key": session_key,
            }
        },
    )

    # Handle a session being revoked during registration.
    if not await db.user_sessions.find_one(
        {
            "session_token": session_token,
            "user_id": current_user.user_id,
        }
    ):
        await db.users.update_one(
            {
                "user_id": current_user.user_id,
                "expo_push_session_key": session_key,
            },
            {
                "$set": {"expo_push_token": None},
                "$unset": {"expo_push_session_key": ""},
            },
        )

        raise HTTPException(
            status_code=401,
            detail="Session no longer active",
        )

    return {"message": "Push token saved"}


@api_router.post("/auth/login")
async def login(login_data: LoginRequest, response: Response):
    """Login with ITS and password"""
    # Find user
    user_doc = await db.users.find_one(
        {"$or": [{"username": login_data.username}, {"its_no": login_data.username}]}
    )
    if not user_doc:
        raise HTTPException(status_code=401, detail="Invalid username or password")
    # Verify password
    if not verify_password(login_data.password, user_doc["password_hash"]):
        raise HTTPException(status_code=401, detail="Invalid username or password")
    # Create session
    session_token = f"session_{uuid.uuid4().hex}"
    expires_at = datetime.now(timezone.utc) + timedelta(days=7)
    new_session = UserSession(
        user_id=user_doc["user_id"], session_token=session_token, expires_at=expires_at
    )
    await db.user_sessions.insert_one(new_session.dict())
    # Set cookie
    response.set_cookie(
        key="session_token",
        value=session_token,
        httponly=True,
        secure=True,
        samesite="lax",
        max_age=7 * 24 * 60 * 60,
        path="/",
    )
    # Return the complete safe User model, including profile completion status.
    return {
        "user": profile_response(User(**user_doc)),
        "session_token": session_token,
    }


@api_router.get("/auth/me")
async def get_me(current_user: User = Depends(get_current_user)):
    """Get current user info"""
    return profile_response(current_user)


@api_router.post("/auth/logout")
async def logout(
    response: Response, request: Request, session_token: Optional[str] = Cookie(None)
):
    """Revoke the supplied session and its associated push registration."""
    auth_header = request.headers.get("Authorization", "")
    scheme, _, bearer = auth_header.partition(" ")
    token = bearer.strip() if scheme.lower() == "bearer" else session_token
    if token:
        await db.user_sessions.delete_one({"session_token": token})
        try:
            session_key = hashlib.sha256(token.encode()).hexdigest()
            await db.users.update_many(
                {"expo_push_session_key": session_key},
                {
                    "$set": {"expo_push_token": None},
                    "$unset": {"expo_push_session_key": ""},
                },
            )
        except Exception:
            logger.warning("Push registration cleanup failed during logout")
    response.delete_cookie(key="session_token", path="/", samesite="lax")
    return {"message": "Logged out successfully"}


@api_router.post("/auth/change-password")
async def change_password(
    password_data: ChangePasswordRequest, current_user: User = Depends(get_current_user)
):
    """Change password for logged-in user"""
    # Get user with password hash
    user_doc = await db.users.find_one({"user_id": current_user.user_id})
    if not user_doc:
        raise HTTPException(status_code=404, detail="User not found")
    # Verify old password
    if not verify_password(password_data.old_password, user_doc["password_hash"]):
        raise HTTPException(status_code=400, detail="Current password is incorrect")
    # Validate new password
    if len(password_data.new_password) < 6:
        raise HTTPException(
            status_code=400, detail="New password must be at least 6 characters"
        )
    # Hash and update new password
    new_password_hash = hash_password(password_data.new_password)
    await db.users.update_one(
        {"user_id": current_user.user_id},
        {"$set": {"password_hash": new_password_hash}},
    )
    await notify_after_commit(
        "Account Security Updated",
        "Your password was changed successfully.",
        {"user_id": current_user.user_id},
    )
    return {"message": "Password changed successfully"}


# ============= SETTINGS PREFERENCES =============


@api_router.get("/settings/preferences")
async def get_settings_preferences(
    current_user: User = Depends(get_current_user),
):
    """Get current user's Settings preferences."""

    user_doc = await db.users.find_one(
        {"user_id": current_user.user_id},
        {
            "_id": 0,
            "notifications_enabled": 1,
            "privacy_mode": 1,
        },
    )

    if user_doc is None:
        raise HTTPException(status_code=404, detail="User not found")

    return {
        "notifications_enabled": user_doc.get("notifications_enabled", True),
        "privacy_mode": user_doc.get("privacy_mode", True),
    }


@api_router.put("/settings/preferences")
async def update_settings_preferences(
    data: UpdateSettingsPreferencesRequest,
    current_user: User = Depends(get_current_user),
):
    """Update current user's Settings preferences."""

    update_data = {}

    if data.notifications_enabled is not None:
        update_data["notifications_enabled"] = data.notifications_enabled

    if data.privacy_mode is not None:
        update_data["privacy_mode"] = data.privacy_mode

    if update_data:
        await db.users.update_one(
            {"user_id": current_user.user_id},
            {"$set": update_data},
        )

    updated_user = await db.users.find_one(
        {"user_id": current_user.user_id},
        {
            "_id": 0,
            "notifications_enabled": 1,
            "privacy_mode": 1,
        },
    )

    if updated_user is None:
        raise HTTPException(status_code=404, detail="User not found")

    return {
        "notifications_enabled": updated_user.get("notifications_enabled", True),
        "privacy_mode": updated_user.get("privacy_mode", True),
    }


def reset_digest(code, salt):
    key = os.environ.get("OTP_SECRET", "")
    if len(key) < 32:
        raise HTTPException(503, "Password recovery temporarily unavailable")
    return hmac.new(key.encode(), f"{salt}:{code}".encode(), hashlib.sha256).hexdigest()


async def reset_rate_limit(scope, limit, seconds):
    # Atomic fixed-window counter; MongoDB _id enforces uniqueness.
    now = datetime.now(timezone.utc)
    bucket = int(now.timestamp()) // seconds
    key = hashlib.sha256(f"{scope}:{seconds}:{bucket}".encode()).hexdigest()
    try:
        await db.password_reset_limits.update_one(
            {"_id": key},
            {
                "$inc": {"count": 1},
                "$setOnInsert": {"expires_at": now + timedelta(seconds=seconds * 2)},
            },
            upsert=True,
        )
    except DuplicateKeyError:
        await db.password_reset_limits.update_one({"_id": key}, {"$inc": {"count": 1}})
    doc = await db.password_reset_limits.find_one({"_id": key})
    if not doc or doc["count"] > limit:
        raise HTTPException(429, "Too many attempts. Please try again later.")


async def reset_user(username):
    if not re.fullmatch(r"[0-9]{8}", username):
        raise HTTPException(400, "Enter an 8-digit ITS number")
    return await db.users.find_one({"username": username})


@api_router.post("/auth/send-reset-otp")
async def send_reset_otp(data: SendOTPRequest, request: Request):
    user = await reset_user(data.username)
    await reset_rate_limit(
        "send-ip:" + (request.client.host if request.client else "unknown"), 20, 3600
    )
    await reset_rate_limit("send-account:" + data.username, 5, 3600)
    if not user or not user.get("email_id"):
        return {
            "message": "If the account has a registered email, an OTP will be sent."
        }
    now = datetime.now(timezone.utc)
    otp = f"{secrets.randbelow(1000000):06d}"
    salt = secrets.token_hex(16)
    digest = reset_digest(otp, salt)
    key = "secure:" + user["user_id"]
    doc = {
        "_id": key,
        "user_id": user["user_id"],
        "salt": salt,
        "digest": digest,
        "email": user["email_id"],
        "password_snapshot": user["password_hash"],
        "attempts": 0,
        "verified": False,
        "ready": False,
        "expires_at": now + timedelta(minutes=10),
        "next_send": now + timedelta(seconds=60),
    }
    try:
        await db.password_reset_otps.replace_one(
            {"_id": key, "next_send": {"$lte": now}}, doc, upsert=True
        )
    except DuplicateKeyError:
        raise HTTPException(429, "Please wait 60 seconds before requesting another OTP")
    if not await send_reset_otp_email(user["email_id"], otp):
        await db.password_reset_otps.delete_one({"_id": key, "salt": salt})
        raise HTTPException(503, "Unable to send OTP. Please try again later.")
    await db.password_reset_otps.update_one(
        {"_id": key, "salt": salt}, {"$set": {"ready": True}}
    )
    return {"message": "If the account has a registered email, an OTP will be sent."}


async def check_reset_code(data, request, require_verified=False):
    user = await reset_user(data.username)
    await reset_rate_limit(
        "check-ip:" + (request.client.host if request.client else "unknown"), 100, 3600
    )
    await reset_rate_limit("check-account:" + data.username, 30, 3600)
    if not user or not re.fullmatch(r"[0-9]{6}", data.otp):
        raise HTTPException(400, "Invalid or expired OTP")
    query = {
        "_id": "secure:" + user["user_id"],
        "ready": True,
        "expires_at": {"$gt": datetime.now(timezone.utc)},
        "attempts": {"$lt": 5},
        "email": user.get("email_id"),
        "password_snapshot": user["password_hash"],
    }
    doc = await db.password_reset_otps.find_one(query)
    if not doc:
        raise HTTPException(400, "Invalid, expired or locked OTP. Request a new code.")
    query["salt"] = doc["salt"]
    if not hmac.compare_digest(doc["digest"], reset_digest(data.otp, doc["salt"])):
        await db.password_reset_otps.update_one(query, {"$inc": {"attempts": 1}})
        raise HTTPException(400, "Invalid OTP")
    if require_verified and not doc["verified"]:
        raise HTTPException(400, "Verify OTP first")
    return user, query


@api_router.post("/auth/verify-reset-otp")
async def verify_reset_otp(data: VerifyOTPRequest, request: Request):
    user, query = await check_reset_code(data, request)
    result = await db.password_reset_otps.update_one(
        query, {"$set": {"verified": True}}
    )
    if not result.matched_count:
        raise HTTPException(400, "OTP expired or replaced")
    return {"verified": True, "message": "OTP verified successfully"}


@api_router.post("/auth/reset-password-with-otp")
async def reset_password_with_otp(data: CompleteResetPasswordRequest, request: Request):
    password = data.new_password
    if len(password.encode("utf-8")) > 72 or not re.fullmatch(
        r"(?=.*[a-z])(?=.*[A-Z])(?=.*[0-9])(?=.*[@$!%*?&]).{8,}", password
    ):
        raise HTTPException(
            400,
            "Use 8+ characters, uppercase, lowercase, number and special character (maximum 72 UTF-8 bytes)",
        )
    user, query = await check_reset_code(data, request, require_verified=True)
    password_hash = await asyncio.to_thread(hash_password, password)

    async def operation(session):
        query["expires_at"] = {"$gt": datetime.now(timezone.utc)}
        query["verified"] = True
        consumed = await db.password_reset_otps.delete_one(query, session=session)
        if not consumed.deleted_count:
            raise HTTPException(400, "OTP expired or already used")
        result = await db.users.update_one(
            {
                "_id": user["_id"],
                "password_hash": user["password_hash"],
                "email_id": user.get("email_id"),
                "username": data.username,
            },
            {"$set": {"password_hash": password_hash}},
            session=session,
        )
        if not result.matched_count:
            raise HTTPException(409, "Account changed. Request a new OTP.")
        await db.user_sessions.delete_many(
            {"user_id": user["user_id"]}, session=session
        )

    async with await client.start_session() as session:
        await session.with_transaction(operation)
    await notify_after_commit(
        "Account Security Updated",
        "Your password was reset successfully.",
        {"user_id": user["user_id"]},
        push=False,
    )
    return {"message": "Password reset successfully"}


# ============= USER/PROFILE ENDPOINTS =============
@api_router.put("/profile")
async def update_profile(
    update_data: UpdateProfileRequest,
    current_user: User = Depends(get_current_user),
):
    """Validate and save the authenticated user's own profile."""
    candidate = current_user.model_dump()
    changes = {}
    provided = update_data.model_dump(exclude_unset=True)
    for field in (
        "name",
        "phone",
        "email_id",
        "picture",
        "age",
        "birth_date",
        "parent_contact",
        "full_address",
        "instrument",
        "joining_year",
    ):
        if field in provided:
            changes[field] = profile_text(provided[field])

    if current_user.role == "admin":
        # Keep both admin login fields unchanged. The startup bootstrap looks up
        # ADMIN_USERNAME, so renaming here could create another admin account.
        if "its_no" in provided and profile_text(provided["its_no"]) not in {
            profile_text(current_user.username),
            profile_text(current_user.its_no),
        }:
            raise HTTPException(400, "Admin username cannot be changed from Profile")
    else:
        its = profile_text(provided.get("its_no", current_user.its_no))
        if not re.fullmatch(r"[0-9]{8}", its):
            raise HTTPException(400, "ITS number must be exactly 8 digits")
        changes["its_no"] = its
        changes["username"] = its

    candidate.update(changes)
    issues = get_profile_issues(
        candidate, require_member_address="full_address" in provided
    )
    if issues:
        raise HTTPException(400, "; ".join(issues))

    if current_user.role != "admin":
        collision = await db.users.find_one(
            {
                "user_id": {"$ne": current_user.user_id},
                "$or": [
                    {"its_no": candidate["its_no"]},
                    {"username": candidate["its_no"]},
                ],
            },
            {"_id": 1},
        )
        if collision:
            raise HTTPException(409, "ITS number already exists")

    try:
        if changes:
            result = await db.users.update_one(
                {"user_id": current_user.user_id},
                {"$set": changes},
            )
            if not result.matched_count:
                raise HTTPException(404, "User not found")
    except DuplicateKeyError:
        raise HTTPException(409, "ITS number already exists")

    user_doc = await db.users.find_one(
        {"user_id": current_user.user_id},
        {"_id": 0, "password_hash": 0},
    )
    if not user_doc:
        raise HTTPException(404, "User not found")

    try:
        notification = NotificationRecord(
            user_id=current_user.user_id,
            title="Profile Updated",
            message="Your profile information was updated successfully",
        )
        await db.notifications.insert_one(notification.model_dump())
    except Exception:
        logger.warning(
            "Profile saved, but the profile-update notification could not be created"
        )

    return profile_response(User(**user_doc))


@api_router.get("/users")
async def get_all_users(current_user: User = Depends(get_current_user)):
    """Get all users"""
    await require_permission("members", current_user)
    # Positive allowlist: never return authentication hashes, recovery answers,
    # device registrations, session data or other internal user fields.
    fields = {
        "_id": 0,
        "user_id": 1,
        "username": 1,
        "its_no": 1,
        "name": 1,
        "phone": 1,
        "email_id": 1,
        "picture": 1,
        "age": 1,
        "birth_date": 1,
        "parent_contact": 1,
        "instrument": 1,
        "joining_year": 1,
        "role": 1,
        "permissions": 1,
        "tag": 1,
        "badge": 1,
    }
    users = await db.users.find({}, fields).to_list(1000)
    return users


@api_router.get("/members-directory")
async def get_members_directory(current_user: User = Depends(get_current_user)):
    # The signed-in directory contains summaries only. Contact details and ITS
    # numbers have separate authorization checks at the profile endpoint.
    return (
        await db.users.find(
            {"role": "member"},
            {
                "_id": 0,
                "user_id": 1,
                "name": 1,
                "picture": 1,
                "instrument": 1,
                "tag": 1,
                "badge": 1,
                "role": 1,
            },
        )
        .sort([("name", 1), ("user_id", 1)])
        .to_list(1000)
    )


@api_router.get("/attendance/members")
async def get_attendance_members(current_user: User = Depends(get_current_user)):
    members = await db.users.find(
        {"role": {"$ne": "admin"}},
        {
            "_id": 0,
            "user_id": 1,
            "name": 1,
            "role": 1,
            "instrument": 1,
            "picture": 1,
            "permissions": 1,
            "tag": 1,
        },
    ).to_list(1000)
    return members


# ============================================================
# ABOUT BAND ENDPOINTS
# ============================================================


@api_router.get("/about/settings")
async def get_about_settings(
    current_user: User = Depends(get_current_user),
):
    """Get the main About page information for authenticated users."""
    document = await db.about_settings.find_one(
        {"settings_id": "about_main"},
        {"_id": 0},
    )

    # Create the default document on first use so the frontend always
    # has usable content even before the admin opens the management page.
    if not document:
        default_settings = AboutSettings().model_dump()
        await db.about_settings.insert_one(default_settings)
        document = default_settings

    return document


@api_router.put("/about/settings")
async def update_about_settings(
    data: UpdateAboutSettingsRequest,
    admin: User = Depends(require_admin),
):
    """Update the main About page information. Admin only."""
    update_dict = data.model_dump(
        exclude_unset=True,
        exclude_none=True,
    )

    # Do not allow an empty string to replace required display fields.
    for field_name, value in update_dict.items():
        if isinstance(value, str) and not value.strip():
            raise HTTPException(
                status_code=400,
                detail=f"{field_name} cannot be empty",
            )
        if isinstance(value, str):
            update_dict[field_name] = value.strip()

    now = datetime.now(timezone.utc)
    update_dict["updated_by"] = admin.user_id
    update_dict["updated_at"] = now

    existing = await db.about_settings.find_one(
        {"settings_id": "about_main"},
        {"_id": 0},
    )

    if existing:
        await db.about_settings.update_one(
            {"settings_id": "about_main"},
            {"$set": update_dict},
        )
    else:
        settings = AboutSettings(
            **update_dict,
            settings_id="about_main",
        )
        await db.about_settings.insert_one(settings.model_dump())

    updated = await db.about_settings.find_one(
        {"settings_id": "about_main"},
        {"_id": 0},
    )

    if not existing or any(
        existing.get(k) != v
        for k, v in update_dict.items()
        if k not in {"updated_by", "updated_at"}
    ):
        await notify_after_commit(
            "About Updated", "The organisation information has been updated.", {}
        )
    return updated


@api_router.get("/about/content")
async def get_about_content(
    section_type: Optional[str] = Query(default=None),
    include_inactive: bool = Query(default=False),
    current_user: User = Depends(get_current_user),
):
    """Get About child-section content. Authenticated users can read active content."""
    if section_type:
        section_type = section_type.strip().lower()
        if section_type not in ABOUT_SECTION_TYPES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid section_type. Allowed values: {', '.join(sorted(ABOUT_SECTION_TYPES))}",
            )

    query = {}

    if section_type:
        query["section_type"] = section_type

    # Only admins may request inactive records for management purposes.
    if not (current_user.role == "admin" and include_inactive):
        query["active"] = True

    records = (
        await db.about_content.find(
            query,
            {"_id": 0},
        )
        .sort("display_order", 1)
        .sort("created_at", 1)
        .to_list(1000)
    )

    return records


@api_router.get("/about/content/{content_id}")
async def get_about_content_item(
    content_id: str,
    current_user: User = Depends(get_current_user),
):
    """Get one About content item."""
    query = {"content_id": content_id}

    if current_user.role != "admin":
        query["active"] = True

    document = await db.about_content.find_one(
        query,
        {"_id": 0},
    )

    if not document:
        raise HTTPException(
            status_code=404,
            detail="About content not found",
        )

    return document


@api_router.post("/about/content")
async def create_about_content(
    data: CreateAboutContentRequest,
    admin: User = Depends(require_admin),
):
    """Create About child-section content. Admin only."""
    section_type = data.section_type.strip().lower()

    if section_type not in ABOUT_SECTION_TYPES:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid section_type. Allowed values: {', '.join(sorted(ABOUT_SECTION_TYPES))}",
        )

    title = data.title.strip()
    if not title:
        raise HTTPException(
            status_code=400,
            detail="title cannot be empty",
        )

    now = datetime.now(timezone.utc)

    content = AboutContent(
        section_type=section_type,
        title=title,
        subtitle=data.subtitle.strip() if data.subtitle else None,
        content=data.content.strip() if data.content else None,
        details=data.details,
        image=data.image,
        display_order=data.display_order,
        active=True,
        created_by=admin.user_id,
        created_at=now,
        updated_at=now,
    )

    await db.about_content.insert_one(content.model_dump())

    await notify_after_commit(
        "About Content Added", f"{section_type.title()}: {title} has been added.", {}
    )
    return {
        "message": "About content created successfully",
        "content": content.model_dump(),
    }


@api_router.put("/about/content/{content_id}")
async def update_about_content(
    content_id: str,
    data: UpdateAboutContentRequest,
    admin: User = Depends(require_admin),
):
    """Update About child-section content. Admin only."""
    existing = await db.about_content.find_one(
        {"content_id": content_id},
        {"_id": 0},
    )

    if not existing:
        raise HTTPException(
            status_code=404,
            detail="About content not found",
        )

    update_dict = data.model_dump(
        exclude_unset=True,
        exclude_none=True,
    )

    if "section_type" in update_dict:
        section_type = update_dict["section_type"].strip().lower()
        if section_type not in ABOUT_SECTION_TYPES:
            raise HTTPException(
                status_code=400,
                detail=f"Invalid section_type. Allowed values: {', '.join(sorted(ABOUT_SECTION_TYPES))}",
            )
        update_dict["section_type"] = section_type

    if "title" in update_dict:
        title = update_dict["title"].strip()
        if not title:
            raise HTTPException(
                status_code=400,
                detail="title cannot be empty",
            )
        update_dict["title"] = title

    for field_name in ("subtitle", "content", "image"):
        if field_name in update_dict and isinstance(update_dict[field_name], str):
            update_dict[field_name] = update_dict[field_name].strip()

    update_dict["updated_at"] = datetime.now(timezone.utc)

    await db.about_content.update_one(
        {"content_id": content_id},
        {"$set": update_dict},
    )

    updated = await db.about_content.find_one(
        {"content_id": content_id},
        {"_id": 0},
    )

    if any(existing.get(k) != v for k, v in update_dict.items() if k != "updated_at"):
        await notify_after_commit(
            "About Content Updated", "An entry in the About section was updated.", {}
        )
    return {
        "message": "About content updated successfully",
        "content": updated,
    }


@api_router.delete("/about/content/{content_id}")
async def delete_about_content(
    content_id: str,
    admin: User = Depends(require_admin),
):
    """Delete About child-section content. Admin only."""
    result = await db.about_content.delete_one({"content_id": content_id})

    if result.deleted_count == 0:
        raise HTTPException(
            status_code=404,
            detail="About content not found",
        )

    await notify_after_commit(
        "About Content Removed", "An entry was removed from the About section.", {}
    )
    return {
        "message": "About content deleted successfully",
        "content_id": content_id,
    }


# ============= ATTENDANCE ENDPOINTS =============
def validate_attendance_input(kind, date, event, records, id_field):
    if kind not in ("practice", "khidmat", "duties"):
        raise HTTPException(422, "Invalid attendance type")
    try:
        if datetime.strptime(date, "%Y-%m-%d").date().isoformat() != date:
            raise ValueError
    except (ValueError, TypeError):
        raise HTTPException(422, "Invalid attendance date")
    if event is not None and (not event.strip() or len(event) > 200):
        raise HTTPException(422, "Invalid event name")
    validate_attendance_items(records, id_field)


def validate_attendance_items(records, id_field):
    ids = [getattr(r, id_field) for r in records]
    if not ids or len(ids) > 999 or len(set(ids)) != len(ids):
        raise HTTPException(422, "Empty, oversized or duplicate attendance records")
    if any(not i.strip() or len(i) > 200 for i in ids) or any(
        r.status not in ("present", "absent") for r in records
    ):
        raise HTTPException(422, "Invalid attendance record")
    return ids


@api_router.post("/attendance")
async def mark_attendance(
    attendance: MarkAttendanceRequest, current_user: User = Depends(get_current_user)
):
    """Mark attendance (single member)"""
    await require_permission("attendance", current_user)
    validate_attendance_input(
        attendance.attendance_type,
        attendance.date,
        attendance.event_name,
        [attendance],
        "user_id",
    )
    if not await db.users.find_one(
        {"user_id": attendance.user_id, "role": {"$ne": "admin"}}
    ):
        raise HTTPException(422, "Invalid member")
    existing = await db.attendance.find_one(
        {
            "session_id": None,
            "user_id": attendance.user_id,
            "attendance_type": attendance.attendance_type,
            "event_name": attendance.event_name,
            "date": attendance.date,
        }
    )
    if existing:
        await db.attendance.update_one(
            {"attendance_id": existing["attendance_id"]},
            {"$set": {"status": attendance.status, "marked_by": current_user.user_id}},
        )
        if existing.get("status") != attendance.status:
            await notify_after_commit(
                "Attendance Updated",
                f"Your attendance for {attendance.event_name or attendance.attendance_type} on {attendance.date} is now {attendance.status}.",
                {"user_id": attendance.user_id},
                attendance_id=existing["attendance_id"],
            )
        return {"message": "Attendance updated"}
    else:
        new_attendance = AttendanceRecord(
            user_id=attendance.user_id,
            attendance_type=attendance.attendance_type,
            event_name=attendance.event_name,
            date=attendance.date,
            status=attendance.status,
            marked_by=current_user.user_id,
        )
        await db.attendance.insert_one(new_attendance.dict())
        await notify_after_commit(
            "Attendance Marked",
            f"Your attendance for {attendance.event_name or attendance.attendance_type} on {attendance.date} was marked {attendance.status}.",
            {"user_id": attendance.user_id},
            attendance_id=new_attendance.attendance_id,
        )
        return {"message": "Attendance marked"}


@api_router.post("/attendance/bulk")
async def mark_bulk_attendance(
    data: BulkAttendanceRequest,
    current_user: User = Depends(get_current_user),
):
    await require_permission("attendance", current_user)
    validate_attendance_input(
        data.attendance_type, data.date, data.event_name, data.records, "user_id"
    )
    if not data.event_name or not data.event_name.strip():
        raise HTTPException(422, "Event name required")
    if data.submission_id is not None and (
        not data.submission_id.strip() or len(data.submission_id) > 128
    ):
        raise HTTPException(422, "Invalid submission ID")
    actor = current_user.user_id
    key = hashlib.sha256(
        json.dumps([actor, data.submission_id or uuid.uuid4().hex]).encode()
    ).hexdigest()
    fingerprint = hashlib.sha256(
        json.dumps(
            [
                data.attendance_type,
                data.date,
                data.event_name,
                sorted((r.user_id, r.status) for r in data.records),
            ],
            ensure_ascii=False,
        ).encode()
    ).hexdigest()
    session = AttendanceSession(
        attendance_type=data.attendance_type,
        event_name=data.event_name,
        date=data.date,
        created_by=actor,
    )
    result = {
        "message": "Attendance saved successfully",
        "session_id": session.session_id,
        "saved_count": len(data.records),
    }
    ids = [r.user_id for r in data.records]

    async def save(tx):
        previous = await db.attendance_requests.find_one({"_id": key}, session=tx)
        if previous:
            if previous["fingerprint"] != fingerprint:
                raise HTTPException(
                    409, "Submission ID already used with different data"
                )
            return previous["result"], False
        users = await db.users.find(
            {"user_id": {"$in": ids}, "role": {"$ne": "admin"}}, session=tx
        ).to_list(None)
        if {u["user_id"] for u in users} != set(ids) or len(users) != len(ids):
            raise HTTPException(422, "Invalid member roster")
        await db.attendance_requests.insert_one(
            {
                "_id": key,
                "fingerprint": fingerprint,
                "result": result,
                "created_at": datetime.now(timezone.utc),
            },
            session=tx,
        )
        await db.attendance_sessions.insert_one(session.dict(), session=tx)
        rows = [
            AttendanceRecord(
                session_id=session.session_id,
                user_id=r.user_id,
                attendance_type=data.attendance_type,
                event_name=data.event_name,
                date=data.date,
                status=r.status,
                marked_by=actor,
            ).dict()
            for r in data.records
        ]
        await db.attendance.insert_many(rows, session=tx)
        await db.notifications.insert_many(
            [
                NotificationRecord(
                    user_id=row["user_id"],
                    title="Attendance Marked",
                    message=f"Your attendance for {data.event_name} on {data.date} was marked {row['status']}.",
                    attendance_id=row["attendance_id"],
                ).dict()
                for row in rows
            ],
            session=tx,
        )
        return result, True

    try:
        async with await client.start_session() as tx:
            response, created = await tx.with_transaction(save)
    except DuplicateKeyError:
        previous = await db.attendance_requests.find_one({"_id": key})
        if not previous or previous["fingerprint"] != fingerprint:
            raise HTTPException(409, "Conflicting attendance submission")
        response, created = previous["result"], False
    return response


@api_router.get("/notifications/my")
async def get_my_notifications(current_user: User = Depends(get_current_user)):
    notifications = (
        await db.notifications.find(
            {"user_id": current_user.user_id},
            {"_id": 0, "push_status": 0, "push_attempted_at": 0},
        )
        .sort("created_at", -1)
        .to_list(100)
    )
    for notification in notifications:
        created_at = notification.get("created_at")
        if isinstance(created_at, datetime):
            if created_at.tzinfo is None:
                created_at = created_at.replace(tzinfo=timezone.utc)
            notification["created_at"] = created_at.isoformat().replace("+00:00", "Z")
    return notifications


@api_router.put("/notifications/read-all")
async def mark_notifications_read(current_user: User = Depends(get_current_user)):
    result = await db.notifications.update_many(
        {
            "user_id": current_user.user_id,
            "is_read": False,
        },
        {
            "$set": {
                "is_read": True,
            }
        },
    )
    return {"message": "Notifications marked as read", "updated": result.modified_count}


@api_router.put("/notifications/read/{notification_id}")
async def mark_notification_read(
    notification_id: str,
    current_user: User = Depends(get_current_user),
):
    await db.notifications.update_one(
        {
            "notification_id": notification_id,
            "user_id": current_user.user_id,
        },
        {"$set": {"is_read": True}},
    )
    return {"message": "Notification marked as read"}


@api_router.get("/notifications/unread-count")
async def get_unread_count(current_user: User = Depends(get_current_user)):
    count = await db.notifications.count_documents(
        {
            "user_id": current_user.user_id,
            "is_read": False,
        }
    )
    return {"count": count}


@api_router.get("/attendance/my/{attendance_type}")
async def get_my_attendance(
    attendance_type: str,
    month: Optional[str] = None,
    current_user: User = Depends(get_current_user),
):
    """Get user's own attendance"""
    query = {"user_id": current_user.user_id, "attendance_type": attendance_type}
    if month:
        query["date"] = {"$regex": f"^{month}"}
    records = await db.attendance.find(query, {"_id": 0}).to_list(None)
    total = len(records)
    present = len([r for r in records if r["status"] == "present"])
    absent = len([r for r in records if r["status"] == "absent"])
    percentage = (present / total * 100) if total > 0 else 0
    return {
        "records": records,
        "total": total,
        "present": present,
        "absent": absent,
        "percentage": round(percentage, 2),
    }


@api_router.get("/attendance/my-history/{attendance_type}")
async def get_my_attendance_history(
    attendance_type: str, current_user: User = Depends(get_current_user)
):
    records = (
        await db.attendance.find(
            {
                "user_id": current_user.user_id,
                "attendance_type": attendance_type,
            },
            {
                "_id": 0,
                "date": 1,
                "status": 1,
                "event_name": 1,
            },
        )
        .sort("date", -1)
        .to_list(None)
    )
    result = []
    for record in records:
        result.append(
            {
                "date": record["date"],
                "attendance_type": attendance_type,
                "event_name": record.get("event_name"),
                "present": 1 if record["status"] == "present" else 0,
                "absent": 1 if record["status"] == "absent" else 0,
                "my_status": record["status"],
            }
        )
    return result


@api_router.get("/attendance/my-stats/{attendance_type}")
async def get_my_attendance_stats(
    attendance_type: str, current_user: User = Depends(get_current_user)
):
    """Get attendance stats for current logged-in user"""
    records = await db.attendance.find(
        {
            "user_id": current_user.user_id,
            "attendance_type": attendance_type,
        },
        {"_id": 0},
    ).to_list(None)
    present = len([r for r in records if r["status"] == "present"])
    absent = len([r for r in records if r["status"] == "absent"])
    total = present + absent
    percentage = round((present / total) * 100) if total > 0 else 0
    return {
        "present": present,
        "absent": absent,
        "total": total,
        "percentage": percentage,
    }


@api_router.get("/attendance/user/{user_id}/{attendance_type}")
async def get_user_attendance(
    user_id: str,
    attendance_type: str,
    month: Optional[str] = None,
    current_user: User = Depends(get_current_user),
):
    """Get specific user's attendance"""
    await require_permission("attendance", current_user)
    query = {"user_id": user_id, "attendance_type": attendance_type}
    if month:
        query["date"] = {"$regex": f"^{month}"}
    records = await db.attendance.find(query, {"_id": 0}).to_list(None)
    total = len(records)
    present = len([r for r in records if r["status"] == "present"])
    absent = len([r for r in records if r["status"] == "absent"])
    percentage = (present / total * 100) if total > 0 else 0
    return {
        "records": records,
        "total": total,
        "present": present,
        "absent": absent,
        "percentage": round(percentage, 2),
    }


@api_router.delete("/attendance/session/{session_id}")
async def delete_attendance_session(
    session_id: str,
    admin: User = Depends(require_admin),
):
    async def remove(tx):
        session = await db.attendance_sessions.find_one(
            {"session_id": session_id}, session=tx
        )
        rows = await db.attendance.find({"session_id": session_id}, session=tx).to_list(
            None
        )
        if not session and not rows:
            raise HTTPException(404, "Attendance session not found")
        now = datetime.now(timezone.utc)
        audit_id = uuid.uuid4().hex
        await db.attendance_audit.insert_one(
            {
                "_id": audit_id,
                "action": "delete",
                "session_id": session_id,
                "actor": admin.user_id,
                "at": now,
                "session": session,
                "record_count": len(rows),
            },
            session=tx,
        )
        if rows:
            await db.attendance_deleted_records.insert_many(
                [{"audit_id": audit_id, "record": row} for row in rows], session=tx
            )
        await db.attendance.delete_many({"session_id": session_id}, session=tx)
        await db.attendance_sessions.delete_one({"session_id": session_id}, session=tx)
        await queue_notifications(
            "Attendance Removed",
            "An attendance session affecting your record was removed.",
            {"user_id": {"$in": list({row["user_id"] for row in rows})}},
            session=tx,
        )
        return {"message": "Attendance session deleted"}

    async with await client.start_session() as tx:
        return await tx.with_transaction(remove)


@api_router.get("/attendance/dates/{attendance_type}")
async def get_attendance_dates(
    attendance_type: str, current_user: User = Depends(get_current_user)
):
    if current_user.role == "admin":
        records = await db.attendance.find(
            {"attendance_type": attendance_type},
            {
                "_id": 0,
                "date": 1,
                "status": 1,
                "session_id": 1,
            },
        ).to_list(None)
        grouped = {}
        for record in records:
            date = record["date"]
            if date not in grouped:
                grouped[date] = {
                    "date": date,
                    "presentCount": 0,
                    "absentCount": 0,
                }
            if record["status"] == "present":
                grouped[date]["presentCount"] += 1
            elif record["status"] == "absent":
                grouped[date]["absentCount"] += 1
        return list(grouped.values())
    records = await db.attendance.find(
        {
            "attendance_type": attendance_type,
            "user_id": current_user.user_id,
        },
        {
            "_id": 0,
            "date": 1,
            "status": 1,
            "session_id": 1,
        },
    ).to_list(None)
    grouped = {}
    for record in records:
        date = record["date"]
        if date not in grouped:
            grouped[date] = {
                "date": date,
                "present": False,
                "absent": False,
            }
        if record["status"] == "present":
            grouped[date]["present"] = True
        elif record["status"] == "absent":
            grouped[date]["absent"] = True
    return list(grouped.values())


@api_router.get("/attendance/history-details/{session_id}")
async def get_attendance_history_details(
    session_id: str,
    current_user: User = Depends(get_current_user),
):
    records = await db.attendance.find({"session_id": session_id}).to_list(None)
    result = []
    for record in records:
        user = await db.users.find_one(
            {"user_id": record["user_id"]},
            {
                "_id": 0,
                "name": 1,
                "role": 1,
            },
        )
        result.append(
            {
                "attendance_id": record["attendance_id"],
                "session_id": record["session_id"],
                "attendance_type": record["attendance_type"],
                "date": record["date"],
                "event_name": record.get("event_name"),
                "user_id": record["user_id"],
                "name": user["name"] if user else "Unknown",
                "role": user["role"] if user else "",
                "status": record["status"],
            }
        )
    return result


@api_router.put("/attendance/session/{session_id}")
async def update_attendance_session(
    session_id: str,
    data: UpdateAttendanceSessionRequest,
    current_user: User = Depends(get_current_user),
):
    await require_permission("attendance", current_user)
    ids = validate_attendance_items(data.records, "attendance_id")

    async def update(tx):
        session = await db.attendance_sessions.find_one(
            {"session_id": session_id}, session=tx
        )
        if not session:
            raise HTTPException(404, "Attendance session not found")
        rows = await db.attendance.find(
            {"session_id": session_id, "attendance_id": {"$in": ids}}, session=tx
        ).to_list(None)
        if len(rows) != len(ids) or {r["attendance_id"] for r in rows} != set(ids):
            raise HTTPException(409, "Attendance records do not match session")
        now = datetime.now(timezone.utc)
        for record in data.records:
            result = await db.attendance.update_one(
                {"session_id": session_id, "attendance_id": record.attendance_id},
                {
                    "$set": {
                        "status": record.status,
                        "marked_by": current_user.user_id,
                        "updated_at": now,
                    }
                },
                session=tx,
            )
            if result.matched_count != 1:
                raise HTTPException(409, "Attendance record changed")
        await db.attendance_sessions.update_one(
            {"session_id": session_id}, {"$set": {"updated_at": now}}, session=tx
        )
        await db.attendance_audit.insert_one(
            {
                "action": "update",
                "session_id": session_id,
                "actor": current_user.user_id,
                "at": now,
                "before": rows,
                "after": [r.dict() for r in data.records],
            },
            session=tx,
        )
        previous_rows = {row["attendance_id"]: row for row in rows}
        changes = [
            NotificationRecord(
                user_id=previous_rows[record.attendance_id]["user_id"],
                attendance_id=record.attendance_id,
                title="Attendance Updated",
                message=f"Your attendance for {session.get('event_name') or session['attendance_type']} on {session['date']} is now {record.status}.",
            ).model_dump()
            for record in data.records
            if previous_rows[record.attendance_id].get("status") != record.status
        ]
        if changes:
            await db.notifications.insert_many(changes, session=tx)
        return {"message": "Attendance updated successfully", "updated_count": len(ids)}

    async with await client.start_session() as tx:
        return await tx.with_transaction(update)


@api_router.get("/attendance/history/{attendance_type}")
async def get_attendance_history(
    attendance_type: str, current_user: User = Depends(get_current_user)
):
    records = await db.attendance.find(
        {"attendance_type": attendance_type}, {"_id": 0}
    ).to_list(None)
    grouped = {}
    for record in records:
        session_id = record.get("session_id")
        # Skip old attendance records that were created
        # before session support existed.
        if not session_id:
            continue
        group_key = session_id
        if group_key not in grouped:
            grouped[group_key] = {
                "session_id": session_id,
                "date": record["date"],
                "attendance_type": attendance_type,
                "event_name": record.get("event_name"),
                "present": 0,
                "absent": 0,
                "created_at": record["created_at"],
            }
        if record["status"] == "present":
            grouped[group_key]["present"] += 1
        else:
            grouped[group_key]["absent"] += 1
    result = list(grouped.values())
    result.sort(
        key=lambda x: x["created_at"],
        reverse=True,
    )
    for item in result:
        item.pop("created_at", None)
    return result


@api_router.get("/attendance/overall-stats/{attendance_type}")
async def get_overall_attendance_stats(
    attendance_type: str,
    current_user: User = Depends(get_current_user),
):
    await require_permission("attendance", current_user)
    records = await db.attendance.find(
        {"attendance_type": attendance_type},
        {
            "_id": 0,
            "date": 1,
            "event_name": 1,
            "status": 1,
            "session_id": 1,
        },
    ).to_list(None)
    present = len([r for r in records if r["status"] == "present"])
    absent = len([r for r in records if r["status"] == "absent"])
    total = present + absent
    percentage = round((present / total) * 100, 2) if total > 0 else 0
    sessions = len({r.get("session_id") for r in records if r.get("session_id")})
    return {
        "sessions": sessions,
        "present": present,
        "absent": absent,
        "percentage": percentage,
    }


@api_router.get("/attendance/export")
async def export_attendance(
    attendance_type: str,
    start_month: Optional[str] = None,
    end_month: Optional[str] = None,
    current_user: User = Depends(get_current_user),
):
    await require_permission(
        "attendance",
        current_user,
    )
    from calendar import monthrange
    from io import BytesIO
    from starlette.concurrency import run_in_threadpool

    if attendance_type not in ("practice", "khidmat", "duties"):
        raise HTTPException(422, "Invalid attendance type")
    query = {"attendance_type": attendance_type}
    bounds = {}
    for value, lower in ((start_month, True), (end_month, False)):
        if value is None:
            continue
        try:
            month = datetime.strptime(value, "%Y-%m")
            if month.strftime("%Y-%m") != value:
                raise ValueError
        except ValueError:
            raise HTTPException(422, "Invalid month; expected YYYY-MM")
        day = 1 if lower else monthrange(month.year, month.month)[1]
        bounds["$gte" if lower else "$lte"] = f"{value}-{day:02d}"
    if start_month and end_month and start_month > end_month:
        raise HTTPException(422, "Start month must not exceed end month")
    if bounds:
        query["date"] = bounds
    records = (
        await db.attendance.find(query, {"_id": 0})
        .sort([("date", 1), ("session_id", 1), ("user_id", 1)])
        .to_list(None)
    )
    if len(records) > 1048575:
        raise HTTPException(
            422, "Export exceeds Excel row limit; select a shorter period"
        )
    ids = list({r.get("user_id") for r in records if r.get("user_id")})
    users = {}
    for offset in range(0, len(ids), 500):
        async for user in db.users.find(
            {"user_id": {"$in": ids[offset : offset + 500]}},
            {"_id": 0, "user_id": 1, "name": 1, "its_no": 1},
        ):
            users[user["user_id"]] = user
    export_rows = []
    for record in records:
        user = users.get(record.get("user_id"), {})
        export_rows.append(
            {
                "date": record.get("date"),
                "attendance_type": record.get("attendance_type"),
                "event_name": record.get("event_name"),
                "name": user.get("name")
                or record.get("member_name")
                or "Former/unknown member",
                "its_no": user.get("its_no") or record.get("its_no") or "",
                "status": record.get("status"),
            }
        )
    buffer = BytesIO()
    await run_in_threadpool(generate_attendance_excel, export_rows, buffer)
    buffer.seek(0)
    filename = f"attendance_{attendance_type}.xlsx"
    return StreamingResponse(
        buffer,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"',
            "Cache-Control": "no-store",
        },
    )


# ============= FEES ENDPOINTS =============


def validate_fee_reason(reason: str):
    reason = reason.strip()

    if len(reason) < 5:
        raise HTTPException(
            status_code=400,
            detail="Please provide a valid reason",
        )

    return reason


def validate_fee_payment_date(value: str):
    try:
        payment_date = datetime.strptime(value, "%Y-%m-%d").date()

        today = datetime.now(timezone(timedelta(hours=5, minutes=30))).date()

        if payment_date.isoformat() != value or payment_date > today:
            raise ValueError

        return payment_date.isoformat()

    except (ValueError, TypeError):
        raise HTTPException(
            status_code=400,
            detail="Invalid payment date",
        )


async def apply_fee_admin_change(
    existing: dict,
    changes: dict,
    action: str,
    reason: str,
    admin: User,
    session=None,
):
    now = datetime.now(timezone.utc)

    changes = {
        **changes,
        "updated_by": admin.user_id,
        "updated_at": now,
    }

    audit_entry = {
        "audit_id": f"audit_{uuid.uuid4().hex}",
        "fee_id": existing["fee_id"],
        "user_id": existing["user_id"],
        "month": existing["month"],
        "action": action,
        "reason": validate_fee_reason(reason),
        "performed_by": admin.user_id,
        "performed_by_name": admin.name,
        "performed_at": now,
        "before": {key: existing.get(key) for key in changes},
        "after": changes.copy(),
    }

    result = await db.fees.update_one(
        {
            "fee_id": existing["fee_id"],
            "updated_at": existing.get("updated_at"),
            "status": existing["status"],
            "is_deleted": (
                True if existing.get("is_deleted", False) else {"$ne": True}
            ),
        },
        {
            "$set": changes,
            "$push": {
                "audit_history": audit_entry,
            },
        },
        session=session,
    )

    if result.matched_count == 0:
        raise HTTPException(
            status_code=409,
            detail=("Fee record changed. Refresh and try again."),
        )

    title = {
        "soft_delete": "Fee Record Removed",
        "correct_date": "Fee Record Corrected",
        "reverse_payment": "Fee Payment Reversed",
        "restore": "Fee Record Restored",
    }.get(action, "Fee Record Updated")
    await queue_member_notice(
        existing["user_id"],
        title,
        f"Your fee record for {existing['month']} has been updated. Check Fees for details.",
        session=session,
    )
    return {
        "message": "Fee record updated successfully",
        "fee_id": existing["fee_id"],
        "action": action,
        "audit_id": audit_entry["audit_id"],
    }


def get_current_fee_month():
    now = datetime.now(timezone(timedelta(hours=5, minutes=30)))
    return now.strftime("%Y-%m")


def get_next_fee_month():
    now = datetime.now(timezone(timedelta(hours=5, minutes=30)))

    if now.month == 12:
        return f"{now.year + 1}-01"

    return f"{now.year}-{now.month + 1:02d}"


def validate_fee_month(month: str):
    try:
        parsed = datetime.strptime(month, "%Y-%m")

        if parsed.strftime("%Y-%m") != month:
            raise ValueError

    except (ValueError, TypeError):
        raise HTTPException(
            status_code=400,
            detail="Invalid month. Use YYYY-MM format",
        )

    return month


def resolve_fee_amount(settings: dict, month: str):
    validate_fee_month(month)

    rate_history = settings.get("rate_history", [])

    if not rate_history:
        raise HTTPException(
            status_code=400,
            detail="Admin must initialize fee rate history",
        )

    applicable_rates = [
        rate for rate in rate_history if rate["effective_month"] <= month
    ]

    if not applicable_rates:
        raise HTTPException(
            status_code=400,
            detail="Month is before the billing start month",
        )

    selected_rate = max(
        applicable_rates,
        key=lambda rate: rate["effective_month"],
    )

    return selected_rate["amount"]


async def get_fee_amount_for_month(month: str, session=None):
    settings = await db.fee_settings.find_one(
        {"_id": "fee_main"},
        {"_id": 0},
        session=session,
    )

    if not settings:
        raise HTTPException(
            status_code=400,
            detail="Admin must configure fee settings first",
        )

    return resolve_fee_amount(settings, month)


@api_router.get("/fees/settings")
async def get_fee_settings(
    current_user: User = Depends(get_current_user),
):
    settings = await db.fee_settings.find_one(
        {"_id": "fee_main"},
        {"_id": 0},
    )

    if not settings:
        return {
            "configured": False,
            "monthly_amount": None,
            "current_monthly_amount": None,
            "billing_start_month": None,
            "rate_history": [],
            "bank_name": None,
            "account_name": None,
            "account_number": None,
            "ifsc_code": None,
            "upi_id": None,
            "qr_image_url": None,
            "admin_whatsapp": None,
        }

    history = settings.get("rate_history", [])
    current_month = get_current_fee_month()

    applicable_rates = [
        rate for rate in history if rate["effective_month"] <= current_month
    ]

    current_amount = None

    if applicable_rates:
        current_amount = max(
            applicable_rates,
            key=lambda rate: rate["effective_month"],
        )["amount"]

    return {
        **settings,
        "configured": bool(history),
        "current_monthly_amount": current_amount,
        "current_month": current_month,
        "next_month": get_next_fee_month(),
    }


@api_router.put("/fees/settings")
async def update_fee_settings(
    data: FeeSettingsRequest,
    admin: User = Depends(require_admin),
):
    async def update_in_transaction(session):
        now = datetime.now(timezone.utc)

        existing = (
            await db.fee_settings.find_one(
                {"_id": "fee_main"},
                {"_id": 0},
                session=session,
            )
            or {}
        )

        history = existing.get("rate_history", [])
        billing_start = existing.get("billing_start_month")

        amount = round(data.monthly_amount, 2)

        if amount <= 0:
            raise HTTPException(
                status_code=400,
                detail="Monthly amount must be positive",
            )

        effective_month = None

        # FIRST TIME CONFIGURATION
        if not history:
            if not data.billing_start_month:
                raise HTTPException(
                    status_code=400,
                    detail="Billing start month is required",
                )

            billing_start = validate_fee_month(data.billing_start_month)

            effective_month = billing_start

            history = [
                {
                    "effective_month": effective_month,
                    "amount": amount,
                    "updated_by": admin.user_id,
                    "updated_by_name": admin.name,
                    "updated_at": now,
                }
            ]

        else:
            # Billing start month cannot be changed casually.
            if (
                data.billing_start_month is not None
                and data.billing_start_month != billing_start
            ):
                raise HTTPException(
                    status_code=400,
                    detail="Billing start month cannot be changed",
                )

            latest_rate = max(
                history,
                key=lambda rate: rate["effective_month"],
            )

            # ONLY CHANGE PRICE WHEN AMOUNT IS DIFFERENT
            if amount != latest_rate["amount"]:

                effective_month = max(
                    get_next_fee_month(),
                    billing_start,
                )

                history = [
                    rate
                    for rate in history
                    if rate["effective_month"] != effective_month
                ]

                history.append(
                    {
                        "effective_month": effective_month,
                        "amount": amount,
                        "updated_by": admin.user_id,
                        "updated_by_name": admin.name,
                        "updated_at": now,
                    }
                )

        history.sort(key=lambda rate: rate["effective_month"])

        update_data = data.model_dump(
            exclude_unset=True,
            exclude={
                "billing_start_month",
                "monthly_amount",
            },
        )

        update_data.update(
            {
                "monthly_amount": amount,
                "billing_start_month": billing_start,
                "rate_history": history,
                "updated_by": admin.user_id,
                "updated_at": now,
            }
        )

        await db.fee_settings.update_one(
            {"_id": "fee_main"},
            {
                "$set": update_data,
                "$setOnInsert": {"created_at": now},
            },
            upsert=True,
            session=session,
        )

        # UPDATE FUTURE UNPAID RECORDS ONLY
        if effective_month:
            future_start = max(
                effective_month,
                get_next_fee_month(),
            )

            # Apply the rate applicable to each future interval, not one flat rate.
            for index, rate in enumerate(history):
                lower = max(future_start, rate["effective_month"])
                upper = (
                    history[index + 1]["effective_month"]
                    if index + 1 < len(history)
                    else None
                )
                if upper is not None and lower >= upper:
                    continue
                month_query = {"$gte": lower}
                if upper is not None:
                    month_query["$lt"] = upper
                await db.fees.update_many(
                    {
                        "month": month_query,
                        "status": "due",
                        "is_deleted": {"$ne": True},
                    },
                    {
                        "$set": {
                            "amount": rate["amount"],
                            "updated_by": admin.user_id,
                            "updated_at": now,
                        }
                    },
                    session=session,
                )

        settings = await db.fee_settings.find_one(
            {"_id": "fee_main"},
            {"_id": 0},
            session=session,
        )

        if effective_month:
            await queue_notifications(
                "Fee Settings Updated",
                f"The monthly fee rate was updated, effective {effective_month}.",
                {"role": "member"},
                session=session,
            )
        return {
            "message": "Fee settings updated successfully",
            "effective_month": effective_month,
            "settings": settings,
        }

    async with await client.start_session() as session:
        return await session.with_transaction(update_in_transaction)


@api_router.post("/fees")
async def update_fee(
    fee_data: UpdateFeeRequest,
    current_user: User = Depends(get_current_user),
):
    await require_permission("fees", current_user)

    validate_fee_month(fee_data.month)

    if fee_data.status != "paid":
        raise HTTPException(
            status_code=403,
            detail=(
                "Payment corrections must be performed "
                "through Admin correction functionality"
            ),
        )

    if not fee_data.paid_date:
        raise HTTPException(
            status_code=400,
            detail="Payment date is required",
        )

    existing = await db.fees.find_one(
        {
            "user_id": fee_data.user_id,
            "month": fee_data.month,
            "is_deleted": {"$ne": True},
        },
        {"_id": 0, "audit_history": 0},
    )

    if not existing:
        raise HTTPException(
            status_code=404,
            detail="Fee record not found. Generate fees first.",
        )

    if fee_data.amount != existing["amount"]:
        raise HTTPException(
            status_code=400,
            detail="Recorded fee amount cannot be changed",
        )

    return await verify_fee_payment(
        BulkMarkFeesPaidRequest(
            user_id=fee_data.user_id,
            months=[fee_data.month],
            paid_date=fee_data.paid_date,
        ),
        current_user=current_user,
        expected_amount=fee_data.amount,
    )


@api_router.post("/fees/mark-paid")
async def mark_multiple_fees_paid(
    data: BulkMarkFeesPaidRequest,
    current_user: User = Depends(get_current_user),
):
    return await verify_fee_payment(data, current_user)


async def verify_fee_payment(data, current_user, expected_amount=None):
    await require_permission("fees", current_user)

    months = sorted(set(data.months))
    if not months or len(data.months) > 12 or len(months) != len(data.months):
        raise HTTPException(400, "Select between 1 and 12 months")
    for month in months:
        validate_fee_month(month)
    payment_date = validate_fee_payment_date(data.paid_date)

    async def verify(session):
        member = await db.users.find_one(
            {"user_id": data.user_id, "role": "member"},
            {"_id": 0, "name": 1},
            session=session,
        )
        if not member:
            raise HTTPException(404, "Member not found")
        records = await db.fees.find(
            {
                "user_id": data.user_id,
                "month": {"$in": months},
                "is_deleted": {"$ne": True},
            },
            {"_id": 0, "audit_history": 0},
            session=session,
        ).to_list(13)
        if len(records) != len(months) or {r["month"] for r in records} != set(months):
            raise HTTPException(400, "Some selected fee records do not exist")
        if any(r["status"] != "due" for r in records):
            raise HTTPException(
                409,
                "Some selected months are no longer pending. Refresh and try again.",
            )
        if expected_amount is not None and any(
            r["amount"] != expected_amount for r in records
        ):
            raise HTTPException(409, "Fee amount changed. Refresh and try again.")
        now = datetime.now(timezone.utc)
        total = round(sum(r["amount"] for r in records), 2)
        for record in records:
            changes = {
                "status": "paid",
                "paid_date": payment_date,
                "updated_by": current_user.user_id,
                "verified_by": current_user.user_id,
                "verified_by_name": current_user.name,
                "verified_at": now,
                "updated_at": now,
            }
            result = await db.fees.update_one(
                {
                    "fee_id": record["fee_id"],
                    "status": "due",
                    "is_deleted": {"$ne": True},
                    "amount": record["amount"],
                    "updated_at": record.get("updated_at"),
                },
                {
                    "$set": changes,
                    "$push": {
                        "audit_history": {
                            "audit_id": f"audit_{uuid.uuid4().hex}",
                            "fee_id": record["fee_id"],
                            "user_id": data.user_id,
                            "month": record["month"],
                            "action": "verify_payment",
                            "reason": "Payment verified",
                            "performed_by": current_user.user_id,
                            "performed_by_name": current_user.name,
                            "performed_at": now,
                            "before": {k: record.get(k) for k in changes},
                            "after": changes.copy(),
                        }
                    },
                },
                session=session,
            )
            if result.modified_count != 1:
                raise HTTPException(409, "Fee records changed. Refresh and try again.")
        notification = NotificationRecord(
            user_id=data.user_id,
            title="Fee Payment Confirmed",
            message=f"Your payment of Rs. {total:,.2f} for {', '.join(months)} has been verified successfully.",
        )
        await db.notifications.insert_one(notification.model_dump(), session=session)
        return {
            "message": "Fee payment verified",
            "failed_months": [],
            "partial_success": False,
            "member_name": member["name"],
            "paid_months": months,
            "paid_count": len(months),
            "total_amount": total,
            "paid_date": payment_date,
            "verified_by": current_user.name,
        }

    async with await client.start_session() as session:
        return await session.with_transaction(verify)


def get_fee_year_query(year: int):
    return {
        "$gte": f"{year}-01",
        "$lt": f"{year + 1}-01",
    }


def calculate_annual_fee_summary(records: list):
    paid = [record for record in records if record["status"] == "paid"]

    pending = [record for record in records if record["status"] == "due"]

    current_month = get_current_fee_month()

    outstanding = [record for record in pending if record["month"] <= current_month]

    total_paid = round(sum(record["amount"] for record in paid), 2)

    total_pending = round(sum(record["amount"] for record in pending), 2)

    return {
        "total_amount": round(total_paid + total_pending, 2),
        "total_paid": total_paid,
        "total_pending": total_pending,
        "total_outstanding": round(sum(record["amount"] for record in outstanding), 2),
        "paid_months": len(paid),
        "pending_months": len(pending),
        "deleted_months": sum(record["status"] == "deleted" for record in records),
        "not_applicable_months": sum(
            record["status"] == "not_applicable" for record in records
        ),
    }


def build_annual_fee_records(
    user_id: str,
    year: int,
    records: list,
    settings: dict,
    allow_projected: bool = True,
):
    records_by_month = {record["month"]: record for record in records}

    billing_start = settings.get("billing_start_month")

    history = settings.get("rate_history", [])

    result = []

    for month_number in range(1, 13):
        month = f"{year}-{month_number:02d}"

        existing = records_by_month.get(month)

        if existing:
            if existing.get("is_deleted", False):
                result.append(
                    {
                        "fee_id": None,
                        "user_id": user_id,
                        "month": month,
                        "amount": None,
                        "status": "deleted",
                        "paid_date": None,
                        "selectable": False,
                        "generated": True,
                    }
                )
                continue

            result.append(
                {
                    **existing,
                    "selectable": existing["status"] == "due",
                    "generated": True,
                }
            )
            continue

        if (
            not allow_projected
            or not billing_start
            or not history
            or month < billing_start
        ):
            result.append(
                {
                    "fee_id": None,
                    "user_id": user_id,
                    "month": month,
                    "amount": 0,
                    "status": "not_applicable",
                    "paid_date": None,
                    "selectable": False,
                    "generated": False,
                }
            )
            continue

        amount = resolve_fee_amount(settings, month)

        result.append(
            {
                "fee_id": None,
                "user_id": user_id,
                "month": month,
                "amount": amount,
                "status": "due",
                "paid_date": None,
                "selectable": True,
                "generated": False,
            }
        )

    return result


@api_router.get("/fees/my/annual")
async def get_my_annual_fees(
    year: int = Query(ge=1900, le=9998),
    current_user: User = Depends(get_current_user),
):
    settings = (
        await db.fee_settings.find_one(
            {"_id": "fee_main"},
            {"_id": 0},
        )
        or {}
    )

    records = (
        await db.fees.find(
            {
                "user_id": current_user.user_id,
                "month": get_fee_year_query(year),
            },
            {
                "_id": 0,
                "audit_history": 0,
                "deletion_reason": 0,
                "deleted_by": 0,
                "deleted_at": 0,
            },
        )
        .sort("month", 1)
        .to_list(None)
    )

    annual_records = build_annual_fee_records(
        user_id=current_user.user_id,
        year=year,
        records=records,
        settings=settings,
        allow_projected=current_user.role == "member",
    )

    return {
        "year": year,
        "configured": bool(settings.get("rate_history")),
        "current_month": get_current_fee_month(),
        "billing_start_month": settings.get("billing_start_month"),
        "summary": calculate_annual_fee_summary(annual_records),
        "fees": annual_records,
    }


@api_router.get("/fees/user/{user_id}/annual")
async def get_member_annual_fees(
    user_id: str,
    year: int = Query(ge=1900, le=9998),
    current_user: User = Depends(get_current_user),
):
    await require_permission("fees", current_user)

    member = await db.users.find_one(
        {"user_id": user_id},
        {
            "_id": 0,
            "user_id": 1,
            "name": 1,
            "its_no": 1,
            "role": 1,
        },
    )

    settings = (
        await db.fee_settings.find_one(
            {"_id": "fee_main"},
            {"_id": 0},
        )
        or {}
    )

    records = (
        await db.fees.find(
            {
                "user_id": user_id,
                "month": get_fee_year_query(year),
            },
            {
                "_id": 0,
                "audit_history": 0,
                "deletion_reason": 0,
                "deleted_by": 0,
                "deleted_at": 0,
            },
        )
        .sort("month", 1)
        .to_list(None)
    )

    if not member and not records:
        raise HTTPException(
            status_code=404,
            detail="Member not found",
        )

    annual_records = build_annual_fee_records(
        user_id=user_id,
        year=year,
        records=records,
        settings=settings,
        allow_projected=bool(member and member["role"] == "member"),
    )

    return {
        "year": year,
        "member": member
        or {
            "user_id": user_id,
            "name": (records[0].get("historical_member_name") or "Former member"),
            "its_no": records[0].get("historical_its_no"),
        },
        "is_former_member": (member is None or member.get("role") != "member"),
        "configured": bool(settings.get("rate_history")),
        "summary": calculate_annual_fee_summary(annual_records),
        "fees": annual_records,
    }


@api_router.get("/fees/annual-summary")
async def get_annual_fee_summary(
    year: int = Query(ge=1900, le=9998),
    current_user: User = Depends(get_current_user),
):
    await require_permission("fees", current_user)

    settings = (
        await db.fee_settings.find_one(
            {"_id": "fee_main"},
            {"_id": 0},
        )
        or {}
    )

    members = (
        await db.users.find(
            {"role": "member"},
            {
                "_id": 0,
                "user_id": 1,
                "name": 1,
                "its_no": 1,
                "picture": 1,
            },
        )
        .sort("name", 1)
        .to_list(None)
    )

    records = await db.fees.find(
        {"month": get_fee_year_query(year)},
        {
            "_id": 0,
            "audit_history": 0,
            "deletion_reason": 0,
            "deleted_by": 0,
            "deleted_at": 0,
        },
    ).to_list(None)

    records_by_user = {}

    for record in records:
        records_by_user.setdefault(record["user_id"], []).append(record)

    active_member_ids = {member["user_id"] for member in members}

    member_summaries = []

    total_paid = 0
    total_pending = 0
    total_outstanding = 0

    for member in members:
        user_id = member["user_id"]

        annual_records = build_annual_fee_records(
            user_id=user_id,
            year=year,
            records=records_by_user.get(user_id, []),
            settings=settings,
        )

        summary = calculate_annual_fee_summary(annual_records)

        member_summaries.append(
            {
                **member,
                **summary,
                "is_former_member": False,
            }
        )

        total_paid += summary["total_paid"]
        total_pending += summary["total_pending"]
        total_outstanding += summary["total_outstanding"]

    # Include historical records belonging to users
    # who are no longer active members.
    for user_id, user_records in records_by_user.items():

        if user_id in active_member_ids:
            continue

        annual_records = build_annual_fee_records(
            user_id=user_id,
            year=year,
            records=user_records,
            settings=settings,
            allow_projected=False,
        )

        summary = calculate_annual_fee_summary(annual_records)

        member_summaries.append(
            {
                "user_id": user_id,
                "name": (
                    user_records[0].get("historical_member_name")
                    or "Former or inactive member"
                ),
                "its_no": user_records[0].get("historical_its_no"),
                "picture": None,
                "is_former_member": True,
                **summary,
            }
        )

        total_paid += summary["total_paid"]
        total_pending += summary["total_pending"]
        total_outstanding += summary["total_outstanding"]

    total_amount = total_paid + total_pending

    return {
        "year": year,
        "configured": bool(settings.get("rate_history")),
        "total_members": len(members),
        "total_historical_members": (len(member_summaries) - len(members)),
        "total_amount": round(total_amount, 2),
        "total_paid": round(total_paid, 2),
        "total_pending": round(total_pending, 2),
        "total_outstanding": round(total_outstanding, 2),
        "collection_percentage": (
            round(total_paid / total_amount * 100, 2) if total_amount else 0
        ),
        "members": member_summaries,
    }


@api_router.get("/fees/export/{year}")
async def export_annual_fees(
    year: int,
    admin: User = Depends(require_admin),
):
    """Export annual fee records. Admin only."""

    if year < 1900 or year > 9998:
        raise HTTPException(
            status_code=400,
            detail="Invalid year",
        )

    settings = (
        await db.fee_settings.find_one(
            {"_id": "fee_main"},
            {"_id": 0},
        )
        or {}
    )

    active_members = (
        await db.users.find(
            {"role": "member"},
            {
                "_id": 0,
                "user_id": 1,
                "name": 1,
                "its_no": 1,
            },
        )
        .sort("name", 1)
        .to_list(None)
    )

    # Include deleted records and audit history
    # because this is an Admin-only export.
    raw_records = (
        await db.fees.find(
            {
                "month": get_fee_year_query(year),
            },
            {"_id": 0},
        )
        .sort(
            [
                ("user_id", 1),
                ("month", 1),
            ]
        )
        .to_list(None)
    )

    records_by_user = {}

    for record in raw_records:

        records_by_user.setdefault(record["user_id"], []).append(record)

    active_member_ids = {member["user_id"] for member in active_members}

    export_members = []

    # Active members
    for member in active_members:

        user_id = member["user_id"]

        annual_records = build_annual_fee_records(
            user_id=user_id,
            year=year,
            records=records_by_user.get(user_id, []),
            settings=settings,
            allow_projected=True,
        )

        export_members.append(
            {
                **member,
                "is_former_member": False,
                "summary": calculate_annual_fee_summary(annual_records),
                "fees": annual_records,
            }
        )

    # Former or inactive members
    historical_ids = [
        user_id for user_id in records_by_user if user_id not in active_member_ids
    ]

    historical_users = await db.users.find(
        {"user_id": {"$in": historical_ids}},
        {
            "_id": 0,
            "user_id": 1,
            "name": 1,
            "its_no": 1,
        },
    ).to_list(None)

    historical_lookup = {user["user_id"]: user for user in historical_users}

    for user_id in historical_ids:

        user_records = records_by_user[user_id]

        existing_user = historical_lookup.get(user_id, {})

        historical_name = (
            existing_user.get("name")
            or user_records[0].get("historical_member_name")
            or "Former or inactive member"
        )

        historical_its = existing_user.get("its_no") or user_records[0].get(
            "historical_its_no"
        )

        annual_records = build_annual_fee_records(
            user_id=user_id,
            year=year,
            records=user_records,
            settings=settings,
            allow_projected=False,
        )

        export_members.append(
            {
                "user_id": user_id,
                "name": historical_name,
                "its_no": historical_its,
                "is_former_member": True,
                "summary": calculate_annual_fee_summary(annual_records),
                "fees": annual_records,
            }
        )

    excel_file = generate_fees_excel(
        year=year,
        members=export_members,
        raw_records=raw_records,
        exported_by=admin.name,
    )

    filename = f"Vajihi_Scout_Fees_{year}.xlsx"

    return StreamingResponse(
        excel_file,
        media_type=(
            "application/vnd.openxmlformats-" "officedocument.spreadsheetml.sheet"
        ),
        headers={
            "Content-Disposition": (f'attachment; filename="{filename}"'),
            "Cache-Control": "no-store",
        },
    )


@api_router.get("/fees/my")
async def get_my_fees(current_user: User = Depends(get_current_user)):
    """Get user's own fee records"""
    fees = (
        await db.fees.find(
            {
                "user_id": current_user.user_id,
                "is_deleted": {"$ne": True},
            },
            {"_id": 0, "audit_history": 0},
        )
        .sort("month", -1)
        .to_list(None)
    )
    total_due = sum(f["amount"] for f in fees if f["status"] == "due")
    total_paid = sum(f["amount"] for f in fees if f["status"] == "paid")
    return {"fees": fees, "total_due": total_due, "total_paid": total_paid}


@api_router.get("/fees/user/{user_id}")
async def get_user_fees(user_id: str, current_user: User = Depends(get_current_user)):
    """Get specific user's fees"""
    await require_permission("fees", current_user)
    fees = (
        await db.fees.find(
            {
                "user_id": user_id,
                "is_deleted": {"$ne": True},
            },
            {"_id": 0, "audit_history": 0},
        )
        .sort("month", -1)
        .to_list(None)
    )
    return fees


@api_router.get("/fees/all")
async def get_all_fees(current_user: User = Depends(get_current_user)):
    """Get all fee records"""
    await require_permission("fees", current_user)
    fees = (
        await db.fees.find(
            {"is_deleted": {"$ne": True}},
            {"_id": 0, "audit_history": 0},
        )
        .sort("month", -1)
        .to_list(None)
    )
    return fees


@api_router.get("/fees/all-detailed")
async def get_all_fees_detailed(current_user: User = Depends(get_current_user)):
    await require_permission("fees", current_user)
    fees = (
        await db.fees.find(
            {"is_deleted": {"$ne": True}},
            {"_id": 0, "audit_history": 0},
        )
        .sort("month", -1)
        .to_list(None)
    )
    result = []
    for fee in fees:
        user = await db.users.find_one(
            {"user_id": fee["user_id"]},
            {
                "_id": 0,
                "name": 1,
                "its_no": 1,
                "role": 1,
            },
        )
        result.append(
            {
                **fee,
                "member_name": user.get("name", "Unknown") if user else "Unknown",
                "its_no": user.get("its_no") if user else None,
                "role": user.get("role") if user else None,
            }
        )
    return result


@api_router.get("/fees/deleted")
async def get_deleted_fees(
    year: int = Query(ge=1900, le=9998),
    admin: User = Depends(require_admin),
):
    records = (
        await db.fees.find(
            {
                "is_deleted": True,
                "month": {
                    "$gte": f"{year}-01",
                    "$lt": f"{year + 1}-01",
                },
            },
            {"_id": 0, "audit_history": 0},
        )
        .sort("deleted_at", -1)
        .to_list(None)
    )

    for record in records:
        member = await db.users.find_one(
            {"user_id": record["user_id"]},
            {"_id": 0, "name": 1, "its_no": 1},
        )

        record["member_name"] = member["name"] if member else "Former member"

        record["its_no"] = member.get("its_no") if member else None

    return {
        "year": year,
        "total_deleted": len(records),
        "records": records,
    }


@api_router.get("/fees/audit")
async def get_fee_audit_history(
    year: int = Query(ge=1900, le=9998),
    admin: User = Depends(require_admin),
):
    pipeline = [
        {
            "$match": {
                "month": {
                    "$gte": f"{year}-01",
                    "$lt": f"{year + 1}-01",
                }
            }
        },
        {
            "$unwind": "$audit_history",
        },
        {
            "$replaceRoot": {
                "newRoot": "$audit_history",
            }
        },
        {
            "$sort": {
                "performed_at": -1,
            }
        },
    ]

    logs = await db.fees.aggregate(pipeline).to_list(None)

    return {
        "year": year,
        "total_logs": len(logs),
        "logs": logs,
    }


@api_router.delete("/fees/{fee_id}")
async def delete_fee(
    fee_id: str,
    data: FeeDeleteRequest,
    admin: User = Depends(require_admin),
):
    async def mutate(session):
        await db.fee_settings.update_one(
            {"_id": "fee_main"}, {"$inc": {"generation_revision": 1}}, session=session
        )
        existing = await db.fees.find_one(
            {
                "fee_id": fee_id,
                "is_deleted": {"$ne": True},
            },
            {"_id": 0},
            session=session,
        )

        if not existing:
            raise HTTPException(
                status_code=404,
                detail="Active fee record not found",
            )

        reason = validate_fee_reason(data.reason)

        return await apply_fee_admin_change(
            existing=existing,
            changes={
                "is_deleted": True,
                "deleted_by": admin.user_id,
                "deleted_at": datetime.now(timezone.utc),
                "deletion_reason": reason,
            },
            action="soft_delete",
            reason=reason,
            admin=admin,
            session=session,
        )

    async with await client.start_session() as session:
        return await session.with_transaction(mutate)


@api_router.put("/fees/{fee_id}/correct")
async def correct_fee_record(
    fee_id: str,
    data: FeeCorrectionRequest,
    admin: User = Depends(require_admin),
):
    async def mutate(session):
        await db.fee_settings.update_one(
            {"_id": "fee_main"}, {"$inc": {"generation_revision": 1}}, session=session
        )
        existing = await db.fees.find_one(
            {
                "fee_id": fee_id,
                "is_deleted": {"$ne": True},
            },
            {"_id": 0},
            session=session,
        )

        if not existing:
            raise HTTPException(
                status_code=404,
                detail="Fee record not found",
            )

        reason = validate_fee_reason(data.reason)

        if existing["status"] != "paid":
            raise HTTPException(
                status_code=400,
                detail="Only paid records can be corrected",
            )

        if data.action == "correct_date":

            if not data.paid_date:
                raise HTTPException(
                    status_code=400,
                    detail="Payment date is required",
                )

            corrected_date = validate_fee_payment_date(data.paid_date)

            if corrected_date == existing.get("paid_date"):
                raise HTTPException(
                    status_code=400,
                    detail="Payment date is unchanged",
                )

            changes = {
                "paid_date": corrected_date,
            }

        elif data.action == "reverse_payment":

            changes = {
                "status": "due",
                "paid_date": None,
                "verified_by": None,
                "verified_by_name": None,
                "verified_at": None,
            }

            # A reversed future payment must use
            # the currently applicable future rate.
            if existing["month"] > get_current_fee_month():
                changes["amount"] = await get_fee_amount_for_month(
                    existing["month"], session=session
                )

        else:
            raise HTTPException(
                status_code=400,
                detail="Invalid correction action",
            )

        return await apply_fee_admin_change(
            existing=existing,
            changes=changes,
            action=data.action,
            reason=reason,
            admin=admin,
            session=session,
        )

    async with await client.start_session() as session:
        return await session.with_transaction(mutate)


@api_router.post("/fees/{fee_id}/restore")
async def restore_fee_record(
    fee_id: str,
    data: FeeRestoreRequest,
    admin: User = Depends(require_admin),
):
    async def mutate(session):
        await db.fee_settings.update_one(
            {"_id": "fee_main"}, {"$inc": {"generation_revision": 1}}, session=session
        )
        existing = await db.fees.find_one(
            {
                "fee_id": fee_id,
                "is_deleted": True,
            },
            {"_id": 0},
            session=session,
        )

        if not existing:
            raise HTTPException(
                status_code=404,
                detail="Deleted fee record not found",
            )

        changes = {
            "is_deleted": False,
            "deleted_by": None,
            "deleted_at": None,
            "deletion_reason": None,
        }

        # Refresh the applicable amount only for
        # unpaid future months.
        if existing["status"] == "due" and existing["month"] > get_current_fee_month():
            changes["amount"] = await get_fee_amount_for_month(
                existing["month"], session=session
            )

        return await apply_fee_admin_change(
            existing=existing,
            changes=changes,
            action="restore",
            reason=data.reason,
            admin=admin,
            session=session,
        )

    async with await client.start_session() as session:
        return await session.with_transaction(mutate)


async def generate_fee_records(current_user: User, *, month=None, year=None):
    """Serialize generation with rate updates and commit the entire batch together."""

    async def generate_in_transaction(session):
        # A real write to the same settings document used by update_fee_settings
        # forces concurrent rate changes and generation to conflict and retry.
        locked = await db.fee_settings.update_one(
            {"_id": "fee_main"},
            {"$inc": {"generation_revision": 1}},
            session=session,
        )
        if not locked.matched_count:
            raise HTTPException(400, "Admin must configure fee settings first")
        settings = await db.fee_settings.find_one(
            {"_id": "fee_main"},
            session=session,
        )
        if not settings.get("rate_history") or not settings.get("billing_start_month"):
            raise HTTPException(400, "Admin must configure fee settings first")
        billing_start = validate_fee_month(settings["billing_start_month"])
        months = (
            [month]
            if month is not None
            else [
                f"{year}-{number:02d}"
                for number in range(1, 13)
                if f"{year}-{number:02d}" >= billing_start
            ]
        )
        if month is not None and month < billing_start:
            raise HTTPException(400, "Month is before the billing start month")
        amounts = {m: resolve_fee_amount(settings, m) for m in months}
        users = await db.users.find(
            {"role": "member"},
            {"_id": 0, "user_id": 1},
            session=session,
        ).to_list(None)
        created = 0
        created_by_member = {}
        for m in months:
            for user in users:
                fee = FeeRecord(
                    user_id=user["user_id"],
                    month=m,
                    amount=amounts[m],
                    status="due",
                    updated_by=current_user.user_id,
                )
                result = await db.fees.update_one(
                    {"user_id": user["user_id"], "month": m},
                    {"$setOnInsert": fee.model_dump()},
                    upsert=True,
                    session=session,
                )
                if result.upserted_id is not None:
                    created += 1
                    created_by_member.setdefault(user["user_id"], []).append(m)
        notices = [
            NotificationRecord(
                user_id=user_id,
                title="Fees Generated",
                message=f"New fee records are available for {', '.join(new_months)}.",
            ).model_dump()
            for user_id, new_months in created_by_member.items()
        ]
        if notices:
            await db.notifications.insert_many(notices, session=session)
        skipped = len(users) * len(months) - created
        if month is not None:
            return {
                "message": f"Generated {created} fee records for {month}",
                "month": month,
                "monthly_amount": amounts[month],
                "total_members": len(users),
                "created": created,
                "skipped": skipped,
            }
        return {
            "message": "Annual fee generation completed",
            "year": year,
            "created": created,
            "skipped": skipped,
            "generated_months": months,
        }

    async with await client.start_session() as session:
        return await session.with_transaction(generate_in_transaction)


@api_router.post("/admin/generate-fees/{month}")
async def generate_monthly_fees(
    month: str, current_user: User = Depends(get_current_user)
):
    await require_permission("fees", current_user)
    validate_fee_month(month)
    return await generate_fee_records(current_user, month=month)


@api_router.post("/admin/generate-annual-fees/{year}")
async def generate_annual_fees(
    year: int, current_user: User = Depends(get_current_user)
):
    await require_permission("fees", current_user)
    if year < 1900 or year > 9998:
        raise HTTPException(400, "Invalid year")
    return await generate_fee_records(current_user, year=year)


@api_router.post("/fees/send-reminders")
async def send_fee_reminders(current_user: User = Depends(get_current_user)):
    await require_permission("fees", current_user)
    due_fees = await db.fees.find(
        {
            "status": "due",
            "is_deleted": {"$ne": True},
            "month": {"$lte": get_current_fee_month()},
        },
        {"_id": 0, "audit_history": 0},
    ).to_list(None)
    sent = 0
    day = datetime.now(timezone(timedelta(hours=5, minutes=30))).date().isoformat()
    for fee in due_fees:
        member = await db.users.find_one(
            {
                "user_id": fee["user_id"],
                "role": "member",
                "notifications_enabled": {"$ne": False},
            },
            {"_id": 1},
        )
        if not member:
            continue
        key = f"fee_reminder:{fee['fee_id']}:{day}"
        notification = NotificationRecord(
            user_id=fee["user_id"],
            title="Fee Reminder",
            message=f"Your fee for {fee['month']} is still pending.",
        )

        # Keep the receipt separate from notifications, which expire after 12 hours.
        async def remind(session):
            if not await db.fees.find_one(
                {"fee_id": fee["fee_id"], "status": "due", "is_deleted": {"$ne": True}},
                session=session,
            ):
                return False
            receipt = await db.fee_reminder_receipts.update_one(
                {"_id": key},
                {"$setOnInsert": {"created_at": datetime.now(timezone.utc)}},
                upsert=True,
                session=session,
            )
            if receipt.upserted_id is None:
                return False
            await db.notifications.insert_one(
                notification.model_dump(), session=session
            )
            return True

        try:
            async with await client.start_session() as session:
                sent += int(await session.with_transaction(remind))
        except DuplicateKeyError:
            if not await db.fee_reminder_receipts.find_one({"_id": key}):
                raise
    return {"message": f"{sent} reminders sent"}


# ============= UNIFORM CATALOG ENDPOINTS =============
async def uniform_stock_write(query, update, *, session):
    stock = await db.uniform_inventory.find_one(query, session=session)
    if stock is None:
        raise HTTPException(409, "Stock missing or insufficient")
    fields = (
        "total_quantity",
        "available_quantity",
        "assigned_quantity",
        "repair_quantity",
        "damaged_quantity",
    )

    def validate(doc):
        values = [doc.get(k, 0) for k in fields]
        if any(type(v) is not int or v < 0 for v in values) or values[0] != sum(
            values[1:]
        ):
            raise HTTPException(
                409, "Inconsistent uniform stock; contact administrator"
            )

    validate(stock)
    result = await db.uniform_inventory.update_one(query, update, session=session)
    updated = await db.uniform_inventory.find_one(
        {"_id": stock["_id"]}, session=session
    )
    validate(updated)
    return result


async def run_uniform_transaction(operation):
    # Each notification record is committed with the uniform mutation.
    # No outbound network requests are made inside the transaction.
    async def callback(session):
        async def queue_notice(title, message, audience=None):
            await queue_notifications(
                title, message, {} if audience is None else audience, session=session
            )

        await db.uniform_mutation_lock.update_one(
            {"_id": "uniforms"}, {"$inc": {"revision": 1}}, upsert=True, session=session
        )
        return await operation(session, queue_notice)

    async with await client.start_session() as session:
        return await session.with_transaction(callback)


@api_router.post("/uniforms/catalog")
async def create_uniform_catalog(
    data: CreateUniformCatalogRequest,
    current_user: User = Depends(get_current_user),
):
    async def operation(session, queue_notice):
        """
        Create a complete uniform package.
        """
        await require_permission("uniforms", current_user)
        if not data.name.strip():
            raise HTTPException(
                status_code=400,
                detail="Uniform name is required",
            )
        if data.price < 0:
            raise HTTPException(
                status_code=400,
                detail="Price cannot be negative",
            )
        if not data.components:
            raise HTTPException(
                status_code=400,
                detail="At least one uniform component is required",
            )
        if current_user.role != "admin" and data.price != 0:
            raise HTTPException(403, "Only administrators may set pricing")
        if len({c.component_id for c in data.components}) != len(data.components):
            raise HTTPException(400, "Duplicate component IDs")
        catalog = UniformCatalog(
            name=data.name.strip(),
            category=data.category.strip(),
            description=data.description,
            guide=data.guide,
            images=data.images,
            components=data.components,
            price=data.price,
            currency=data.currency,
            is_mandatory=data.is_mandatory,
            display_order=data.display_order,
            created_by=current_user.user_id,
        )
        await db.uniform_catalog.insert_one(catalog.model_dump(), session=session)

        await queue_notice(
            "New Uniform Added",
            f"{catalog.name} has been added to the uniform catalogue.",
        )

        return catalog

    return await run_uniform_transaction(operation)


@api_router.get("/uniforms/catalog")
async def get_uniform_catalog(
    current_user: User = Depends(get_current_user),
):
    """
    Get all active uniform catalogue items with inventory statistics.

    Visible to all authenticated users.

    Statistics:
        total       = total quantity owned by organisation
        available   = currently available quantity
        assigned    = currently assigned quantity
        not_usable  = under repair + damaged quantity
    """

    catalog = (
        await db.uniform_catalog.find(
            {"active": True},
            {"_id": 0},
        )
        .sort("display_order", 1)
        .to_list(1000)
    )

    result = []

    for item in catalog:
        catalog_id = item.get("catalog_id")

        # Get all inventory records belonging to this uniform.
        inventory_items = await db.uniform_inventory.find(
            {
                "catalog_id": catalog_id,
            },
            {
                "_id": 0,
                "total_quantity": 1,
                "available_quantity": 1,
                "assigned_quantity": 1,
                "repair_quantity": 1,
                "damaged_quantity": 1,
            },
        ).to_list(5000)

        # Calculate organisation-wide totals for this uniform.
        total_quantity = sum(
            int(inventory.get("total_quantity", 0) or 0)
            for inventory in inventory_items
        )

        available_quantity = sum(
            int(inventory.get("available_quantity", 0) or 0)
            for inventory in inventory_items
        )

        assigned_quantity = sum(
            int(inventory.get("assigned_quantity", 0) or 0)
            for inventory in inventory_items
        )

        repair_quantity = sum(
            int(inventory.get("repair_quantity", 0) or 0)
            for inventory in inventory_items
        )

        damaged_quantity = sum(
            int(inventory.get("damaged_quantity", 0) or 0)
            for inventory in inventory_items
        )

        not_usable_quantity = repair_quantity + damaged_quantity

        # Add statistics without changing the existing
        # catalogue structure.
        item["stats"] = {
            "total": total_quantity,
            "available": available_quantity,
            "assigned": assigned_quantity,
            "not_usable": not_usable_quantity,
        }

        result.append(item)

    return result


@api_router.get("/uniforms/catalog/{catalog_id}")
async def get_uniform_catalog_item(
    catalog_id: str,
    current_user: User = Depends(get_current_user),
):
    """
    Get complete details for one uniform catalogue item.

    Includes:
        - catalogue information
        - images
        - description
        - organisation inventory statistics
        - component inventory information
        - current user's assignment for this uniform
    """

    # ========================================================
    # CATALOG
    # ========================================================
    item = await db.uniform_catalog.find_one(
        {
            "catalog_id": catalog_id,
            "active": True,
        },
        {
            "_id": 0,
        },
    )

    if not item:
        raise HTTPException(
            status_code=404,
            detail="Catalog item not found",
        )

    # ========================================================
    # INVENTORY
    # ========================================================
    inventory_items = await db.uniform_inventory.find(
        {
            "catalog_id": catalog_id,
        },
        {
            "_id": 0,
        },
    ).to_list(5000)

    # ========================================================
    # ORGANISATION STATISTICS
    # ========================================================
    total_quantity = sum(
        int(item.get("total_quantity", 0) or 0) for item in inventory_items
    )

    available_quantity = sum(
        int(item.get("available_quantity", 0) or 0) for item in inventory_items
    )

    assigned_quantity = sum(
        int(item.get("assigned_quantity", 0) or 0) for item in inventory_items
    )

    repair_quantity = sum(
        int(item.get("repair_quantity", 0) or 0) for item in inventory_items
    )

    damaged_quantity = sum(
        int(item.get("damaged_quantity", 0) or 0) for item in inventory_items
    )

    not_usable_quantity = repair_quantity + damaged_quantity

    # ========================================================
    # COMPONENT DETAILS
    # ========================================================
    detailed_components = []

    for component in item.get("components", []):
        component_id = component.get("component_id")

        component_inventory = [
            inventory
            for inventory in inventory_items
            if inventory.get("component_id") == component_id
        ]

        component_total = sum(
            int(inventory.get("total_quantity", 0) or 0)
            for inventory in component_inventory
        )

        component_available = sum(
            int(inventory.get("available_quantity", 0) or 0)
            for inventory in component_inventory
        )

        component_assigned = sum(
            int(inventory.get("assigned_quantity", 0) or 0)
            for inventory in component_inventory
        )

        component_repair = sum(
            int(inventory.get("repair_quantity", 0) or 0)
            for inventory in component_inventory
        )

        component_damaged = sum(
            int(inventory.get("damaged_quantity", 0) or 0)
            for inventory in component_inventory
        )

        detailed_components.append(
            {
                **component,
                "inventory": component_inventory,
                "stats": {
                    "total": component_total,
                    "available": component_available,
                    "assigned": component_assigned,
                    "not_usable": (component_repair + component_damaged),
                },
            }
        )

    # ========================================================
    # CURRENT USER ASSIGNMENT
    # ========================================================
    my_assignment = await db.member_uniforms.find_one(
        {
            "user_id": current_user.user_id,
            "catalog_id": catalog_id,
            "assignment_status": {"$ne": "returned"},
        },
        {
            "_id": 0,
        },
        sort=[
            ("assigned_date", -1),
        ],
    )

    # ========================================================
    # RESPONSE
    # ========================================================
    return {
        **item,
        "stats": {
            "total": total_quantity,
            "available": available_quantity,
            "assigned": assigned_quantity,
            "not_usable": not_usable_quantity,
        },
        "components": detailed_components,
        "my_assignment": my_assignment,
    }


@api_router.put("/uniforms/catalog/{catalog_id}")
async def update_uniform_catalog(
    catalog_id: str,
    data: UpdateUniformCatalogRequest,
    current_user: User = Depends(get_current_user),
):
    async def operation(session, queue_notice):
        """
        Update uniform catalogue.
        Admin:
            Can update everything including price.
        Permitted uniform user:
            Can update catalogue details/components/images,
            but cannot change price.
        """
        await require_permission("uniforms", current_user)
        existing = await db.uniform_catalog.find_one(
            {"catalog_id": catalog_id}, session=session
        )
        if not existing:
            raise HTTPException(
                status_code=404,
                detail="Catalog item not found",
            )
        update_data = data.model_dump(
            exclude_unset=True,
            exclude_none=True,
        )
        # --------------------------------------------------------
        # PRICE PROTECTION
        # --------------------------------------------------------
        if current_user.role != "admin":
            update_data.pop("price", None)
            update_data.pop("currency", None)
        if current_user.role != "admin":
            update_data.pop("active", None)
        if "components" in update_data:
            components_by_id = {c["component_id"]: c for c in update_data["components"]}
            if not components_by_id or len(components_by_id) != len(
                update_data["components"]
            ):
                raise HTTPException(400, "Invalid or duplicate components")
            stocks = await db.uniform_inventory.find(
                {"catalog_id": catalog_id}, session=session
            ).to_list(None)
            for stock in stocks:
                component = components_by_id.get(stock["component_id"])
                if not component or stock["size"] not in component.get(
                    "available_sizes", []
                ):
                    raise HTTPException(409, "Component or size has existing stock")
            history = await db.member_uniforms.find(
                {"catalog_id": catalog_id}, session=session
            ).to_list(None)
            for record in history:
                for old in record.get("components", []):
                    component = components_by_id.get(old.get("component_id"))
                    if not component or (
                        old.get("size")
                        and old["size"] not in component.get("available_sizes", [])
                    ):
                        raise HTTPException(
                            409, "Component or size has assignment history"
                        )
        if not update_data:
            return {"message": "No changes provided"}
        update_data["updated_at"] = datetime.now(timezone.utc)
        await db.uniform_catalog.update_one(
            {"catalog_id": catalog_id}, {"$set": update_data}, session=session
        )

        updated_catalog = await db.uniform_catalog.find_one(
            {"catalog_id": catalog_id}, {"_id": 0}, session=session
        )

        if any(
            existing.get(k) != v for k, v in update_data.items() if k != "updated_at"
        ):
            await queue_notice(
                "Uniform Updated",
                f"{updated_catalog['name']} has been updated.",
            )

        return {"message": "Catalog updated successfully"}

    return await run_uniform_transaction(operation)


@api_router.delete("/uniforms/catalog/{catalog_id}")
async def delete_uniform_catalog(
    catalog_id: str,
    admin: User = Depends(require_admin),
):
    async def operation(session, queue_notice):
        """Delete catalog item"""
        inventory_exists = await db.uniform_inventory.find_one(
            {"catalog_id": catalog_id}, session=session
        )
        if inventory_exists:
            raise HTTPException(
                status_code=400,
                detail="Cannot delete. Inventory exists for this catalog item.",
            )
        for collection in (
            db.member_uniforms,
            db.uniform_repairs,
            db.uniform_purchases,
        ):
            if await collection.find_one({"catalog_id": catalog_id}, session=session):
                raise HTTPException(409, "Catalogue has historical references")
        result = await db.uniform_catalog.delete_one(
            {"catalog_id": catalog_id}, session=session
        )
        if result.deleted_count == 0:
            raise HTTPException(
                status_code=404,
                detail="Catalog item not found",
            )
        await queue_notice(
            "Uniform Removed", "An item was removed from the uniform catalogue."
        )
        return {"message": "Catalog deleted successfully"}

    return await run_uniform_transaction(operation)


# ============= UNIFORM INVENTORY ENDPOINTS =============
@api_router.post("/uniforms/inventory")
async def create_uniform_inventory(
    data: CreateUniformInventoryRequest,
    current_user: User = Depends(get_current_user),
):
    async def operation(session, queue_notice):
        await require_permission("uniforms", current_user)
        catalog = await db.uniform_catalog.find_one(
            {"catalog_id": data.catalog_id}, session=session
        )
        if not catalog:
            raise HTTPException(
                status_code=404,
                detail="Uniform catalog not found",
            )
        component = next(
            (
                c
                for c in catalog.get("components", [])
                if c.get("component_id") == data.component_id
            ),
            None,
        )
        if not component:
            raise HTTPException(
                status_code=404,
                detail="Uniform component not found",
            )
        if data.size not in component.get("available_sizes", []):
            raise HTTPException(
                status_code=400,
                detail="Invalid size for selected component",
            )
        existing = await db.uniform_inventory.find_one(
            {
                "catalog_id": data.catalog_id,
                "component_id": data.component_id,
                "size": data.size,
            },
            session=session,
        )
        if existing:
            raise HTTPException(
                status_code=400,
                detail="Inventory already exists for this component and size",
            )
        inventory = UniformInventory(
            catalog_id=data.catalog_id,
            component_id=data.component_id,
            size=data.size,
            total_quantity=data.total_quantity,
            available_quantity=data.total_quantity,
            purchase_price=data.purchase_price,
            supplier=data.supplier,
            purchase_date=data.purchase_date,
            notes=data.notes,
            minimum_stock=data.minimum_stock,
            created_by=current_user.user_id,
        )
        await db.uniform_inventory.insert_one(inventory.model_dump(), session=session)

        await queue_notice(
            "Uniform Stock Added",
            f"New stock added for {catalog.get('name', 'uniform')} - "
            f"{component.get('name', 'component')} ({data.size}), "
            f"quantity: {data.total_quantity}.",
            manager_audience("uniforms"),
        )

        return inventory

    return await run_uniform_transaction(operation)


@api_router.get("/uniforms/inventory")
async def get_uniform_inventory(
    current_user: User = Depends(get_current_user),
):
    """Get all uniform inventory with catalog/component details."""
    await require_permission("uniforms", current_user)
    inventory = await db.uniform_inventory.find(
        {},
        {"_id": 0},
    ).to_list(5000)
    result = []
    for item in inventory:
        catalog = await db.uniform_catalog.find_one(
            {
                "catalog_id": item["catalog_id"],
            },
            {
                "_id": 0,
                "name": 1,
                "category": 1,
                "components": 1,
            },
        )
        component = None
        if catalog:
            component = next(
                (
                    c
                    for c in catalog.get("components", [])
                    if c.get("component_id") == item["component_id"]
                ),
                None,
            )
        result.append(
            {
                **item,
                "uniform_name": catalog.get("name") if catalog else None,
                "category": catalog.get("category") if catalog else None,
                "component_name": (component.get("name") if component else None),
            }
        )
    return result


@api_router.get("/uniforms/inventory/{inventory_id}")
async def get_uniform_inventory_item(
    inventory_id: str,
    current_user: User = Depends(get_current_user),
):
    """Get one uniform inventory item."""
    await require_permission("uniforms", current_user)
    inventory = await db.uniform_inventory.find_one(
        {
            "inventory_id": inventory_id,
        },
        {
            "_id": 0,
        },
    )
    if not inventory:
        raise HTTPException(
            status_code=404,
            detail="Inventory not found",
        )
    catalog = await db.uniform_catalog.find_one(
        {
            "catalog_id": inventory["catalog_id"],
        },
        {
            "_id": 0,
            "name": 1,
            "category": 1,
            "components": 1,
        },
    )
    component = None
    if catalog:
        component = next(
            (
                c
                for c in catalog.get("components", [])
                if c.get("component_id") == inventory["component_id"]
            ),
            None,
        )
    return {
        **inventory,
        "uniform_name": catalog.get("name") if catalog else None,
        "category": catalog.get("category") if catalog else None,
        "component_name": (component.get("name") if component else None),
    }


@api_router.put("/uniforms/inventory/{inventory_id}")
async def update_uniform_inventory(
    inventory_id: str,
    data: UpdateUniformInventoryRequest,
    current_user: User = Depends(get_current_user),
):
    async def operation(session, queue_notice):
        """Update uniform inventory details."""
        await require_permission("uniforms", current_user)
        existing = await db.uniform_inventory.find_one(
            {
                "inventory_id": inventory_id,
            },
            session=session,
        )
        if not existing:
            raise HTTPException(
                status_code=404,
                detail="Inventory not found",
            )
        update_data = data.model_dump(
            exclude_unset=True,
            exclude_none=True,
        )
        if not update_data:
            return {"message": "No changes provided"}
        # --------------------------------------------------------
        # QUANTITY PROTECTION
        # --------------------------------------------------------
        if "total_quantity" in update_data:
            new_total = update_data["total_quantity"]
            assigned = existing.get(
                "assigned_quantity",
                0,
            )
            repair = existing.get(
                "repair_quantity",
                0,
            )
            damaged = existing.get(
                "damaged_quantity",
                0,
            )
            minimum_required = assigned + repair + damaged
            if new_total < minimum_required:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "Total quantity cannot be less than "
                        "assigned, repair and damaged quantity."
                    ),
                )
            update_data["available_quantity"] = new_total - assigned - repair - damaged
        update_data["updated_at"] = datetime.now(timezone.utc)
        await uniform_stock_write(
            {
                "inventory_id": inventory_id,
            },
            {
                "$set": update_data,
            },
            session=session,
        )

        catalog = await db.uniform_catalog.find_one(
            {"catalog_id": existing["catalog_id"]},
            {"_id": 0, "name": 1, "components": 1},
            session=session,
        )

        component_name = "component"

        if catalog:
            component = next(
                (
                    c
                    for c in catalog.get("components", [])
                    if c.get("component_id") == existing.get("component_id")
                ),
                None,
            )

            if component:
                component_name = component.get("name", "component")

        uniform_name = catalog.get("name", "uniform") if catalog else "uniform"

        if any(
            existing.get(k) != v for k, v in update_data.items() if k != "updated_at"
        ):
            await queue_notice(
                "Uniform Stock Updated",
                f"{uniform_name} - {component_name} ({existing.get('size', 'size')}) stock was updated.",
                manager_audience("uniforms"),
            )

        return {"message": "Inventory updated successfully"}

    return await run_uniform_transaction(operation)


# ============================================================
# RETURN UNIFORM COMPONENTS
# ============================================================
@api_router.put("/uniforms/return/{assignment_id}")
async def return_uniform(
    assignment_id: str,
    data: ReturnUniformRequest,
    current_user: User = Depends(get_current_user),
):
    async def operation(session, queue_notice):
        """
        Return selected components from a uniform assignment.
        Admin / permitted users:
            Can return components for any member.
        Normal members:
            Can return components only from their own assignment.
        Supports partial and complete returns.
        """
        # ========================================================
        # FIND ASSIGNMENT
        # ========================================================
        assignment = await db.member_uniforms.find_one(
            {
                "assignment_id": assignment_id,
            },
            {
                "_id": 0,
            },
            session=session,
        )
        if not assignment:
            raise HTTPException(
                status_code=404,
                detail="Assignment not found",
            )
        # ========================================================
        # PERMISSION / OWNERSHIP
        # ========================================================
        is_admin = current_user.role == "admin"
        has_uniform_permission = False
        try:
            await require_permission(
                "uniforms",
                current_user,
            )
            has_uniform_permission = True
        except HTTPException:
            has_uniform_permission = False
        # Normal member can only return their own uniform.
        if not is_admin and not has_uniform_permission:
            if assignment.get("user_id") != current_user.user_id:
                raise HTTPException(
                    status_code=403,
                    detail=("You can only return " "your own uniform"),
                )
        # ========================================================
        # VALIDATE REQUEST
        # ========================================================
        if not data.components:
            raise HTTPException(
                status_code=400,
                detail="At least one component must be selected",
            )
        components = assignment.get(
            "components",
            [],
        )
        return_updates = {
            item.component_id: item.condition_returned for item in data.components
        }
        # Prevent duplicate component entries.
        if len(return_updates) != len(data.components):
            raise HTTPException(
                status_code=400,
                detail="Duplicate component in return request",
            )
        if not set(return_updates).issubset(
            {c.get("component_id") for c in components}
        ):
            raise HTTPException(400, "Unknown return component")
        returned_any = False
        # ========================================================
        # PROCESS RETURNS
        # ========================================================
        for component in components:
            component_id = component.get("component_id")
            if component_id not in return_updates:
                continue
            current_status = component.get("status")
            # Only assigned or repair components can be returned.
            if current_status not in [
                "assigned",
                "repair",
            ]:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"{component.get('component_name', 'Component')} "
                        "is not currently active"
                    ),
                )
            inventory_id = component.get("inventory_id")
            quantity = component.get(
                "quantity",
                1,
            )
            condition = (return_updates[component_id] or "").strip().lower()
            # ----------------------------------------------------
            # VALIDATE CONDITION
            # ----------------------------------------------------
            if condition not in [
                "good",
                "new",
                "usable",
                "damaged",
                "lost",
            ]:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        "Invalid return condition. "
                        "Use good, new, usable, damaged, "
                        "or lost."
                    ),
                )
            # ----------------------------------------------------
            # INVENTORY
            # ----------------------------------------------------
            if not inventory_id:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"{component.get('component_name', 'Component')} "
                        "is not linked to inventory"
                    ),
                )
            inventory = await db.uniform_inventory.find_one(
                {
                    "inventory_id": inventory_id,
                },
                session=session,
            )
            if not inventory:
                raise HTTPException(
                    status_code=404,
                    detail=(
                        f"Inventory not found for "
                        f"{component.get('component_name', 'component')}"
                    ),
                )
            # ----------------------------------------------------
            # INVENTORY MOVEMENT
            # ----------------------------------------------------
            if type(quantity) is not int or quantity < 1:
                raise HTTPException(409, "Invalid stored quantity")
            if current_status == "repair":
                raise HTTPException(
                    409, "Complete the repair before returning this component"
                )
            inventory_update = {}
            # Component was assigned and is now being returned.
            if current_status == "assigned":
                inventory_update["assigned_quantity"] = -quantity
            # Component was already moved from assigned
            # into repair when the repair request was created.
            elif current_status == "repair":
                inventory_update["repair_quantity"] = -quantity
            # ----------------------------------------------------
            # GOOD / USABLE
            # ----------------------------------------------------
            if condition in [
                "good",
                "new",
                "usable",
            ]:
                inventory_update["available_quantity"] = quantity
            # ----------------------------------------------------
            # DAMAGED
            # ----------------------------------------------------
            elif condition == "damaged":
                inventory_update["damaged_quantity"] = quantity
            # ----------------------------------------------------
            # LOST
            # ----------------------------------------------------
            elif condition == "lost":
                # Lost inventory leaves active stock and
                # does not return to available stock.
                inventory_update["total_quantity"] = -quantity
            # ----------------------------------------------------
            # UPDATE INVENTORY
            # ----------------------------------------------------
            await uniform_stock_write(
                {
                    "inventory_id": inventory_id,
                },
                {
                    "$inc": inventory_update,
                    "$set": {
                        "updated_at": datetime.now(timezone.utc),
                    },
                },
                session=session,
            )
            # ----------------------------------------------------
            # UPDATE COMPONENT
            # ----------------------------------------------------
            component["status"] = "returned"
            component["condition_returned"] = condition
            returned_any = True
        # ========================================================
        # NOTHING RETURNED
        # ========================================================
        if not returned_any:
            raise HTTPException(
                status_code=400,
                detail=("No active components selected " "for return"),
            )
        # ========================================================
        # ASSIGNMENT STATUS
        # ========================================================
        all_returned = all(
            component.get("status") == "returned" for component in components
        )
        any_active = any(
            component.get("status")
            in [
                "assigned",
                "repair",
            ]
            for component in components
        )
        if all_returned:
            assignment_status = "returned"
        elif any_active:
            assignment_status = "partial"
        else:
            assignment_status = "returned"
        # ========================================================
        # UPDATE ASSIGNMENT
        # ========================================================
        update_data = {
            "components": components,
            "assignment_status": assignment_status,
            "updated_at": datetime.now(timezone.utc),
        }
        # Only set return_date when at least one component
        # has actually been returned.
        if data.return_date:
            update_data["return_date"] = data.return_date
        if data.remarks is not None:
            update_data["remarks"] = data.remarks
        await db.member_uniforms.update_one(
            {
                "assignment_id": assignment_id,
            },
            {
                "$set": update_data,
            },
            session=session,
        )
        # ========================================================
        # RESPONSE
        # ========================================================
        await queue_notice(
            "Uniform Returned",
            "A uniform return was recorded. Check your uniform assignments.",
            manager_audience("uniforms", member_id=assignment["user_id"]),
        )
        return {
            "message": ("Uniform components returned successfully"),
            "assignment_id": assignment_id,
            "assignment_status": assignment_status,
            "returned_components": [
                {
                    "component_id": component.get("component_id"),
                    "component_name": component.get("component_name"),
                    "condition_returned": component.get("condition_returned"),
                }
                for component in components
                if component.get("status") == "returned"
                and component.get("component_id") in return_updates
            ],
        }

    return await run_uniform_transaction(operation)


@api_router.delete("/uniforms/inventory/{inventory_id}")
async def delete_uniform_inventory(
    inventory_id: str,
    current_user: User = Depends(require_admin),
):
    async def operation(session, queue_notice):
        """Delete uniform inventory."""
        inventory = await db.uniform_inventory.find_one(
            {
                "inventory_id": inventory_id,
            },
            session=session,
        )
        if not inventory:
            raise HTTPException(
                status_code=404,
                detail="Inventory not found",
            )
        if any(
            inventory.get(k, 0) != 0 for k in ("assigned_quantity", "repair_quantity")
        ):
            raise HTTPException(409, "Stock is assigned or under repair")
        if (
            await db.member_uniforms.find_one(
                {"components.inventory_id": inventory_id}, session=session
            )
            or await db.uniform_repairs.find_one(
                {"inventory_id": inventory_id}, session=session
            )
            or await db.uniform_purchases.find_one(
                {"inventory_id": inventory_id}, session=session
            )
        ):
            raise HTTPException(409, "Stock has historical references")
        assigned = await db.member_uniforms.count_documents(
            {
                "components": {
                    "$elemMatch": {
                        "inventory_id": inventory_id,
                        "status": {
                            "$in": [
                                "assigned",
                                "repair",
                            ]
                        },
                    }
                }
            },
            session=session,
        )
        if assigned > 0:
            raise HTTPException(
                status_code=400,
                detail=(
                    "Inventory is currently assigned "
                    "to members and cannot be deleted."
                ),
            )
        await db.uniform_inventory.delete_one(
            {
                "inventory_id": inventory_id,
            },
            session=session,
        )
        await queue_notice(
            "Uniform Stock Removed",
            "A uniform stock record was removed.",
            manager_audience("uniforms"),
        )
        return {"message": "Inventory deleted successfully"}

    return await run_uniform_transaction(operation)


# ============================================================
# ASSIGN UNIFORM PACKAGE
# ============================================================
@api_router.post("/uniforms/assign")
async def assign_uniform(
    data: AssignUniformRequest,
    current_user: User = Depends(get_current_user),
):
    async def operation(session, queue_notice):
        """
        Assign a uniform package to a member.
        Supports:
        - Full assignment
        - Partial assignment
        - Mandatory components
        - Component-specific sizes
        - Component-specific payment
        - Component-specific quantities
        Inventory is validated completely before stock is changed.
        """
        await require_permission("uniforms", current_user)
        # ========================================================
        # MEMBER
        # ========================================================
        member = await db.users.find_one(
            {
                "user_id": data.user_id,
                "role": {"$ne": "admin"},
            },
            {
                "_id": 0,
                "user_id": 1,
                "name": 1,
            },
            session=session,
        )
        if not member:
            raise HTTPException(
                status_code=404,
                detail="Member not found",
            )
        # ========================================================
        # CATALOG
        # ========================================================
        catalog = await db.uniform_catalog.find_one(
            {
                "catalog_id": data.catalog_id,
                "active": True,
            },
            {
                "_id": 0,
            },
            session=session,
        )
        if not catalog:
            raise HTTPException(
                status_code=404,
                detail="Uniform catalog not found",
            )
        catalog_components = {
            component["component_id"]: component
            for component in catalog.get("components", [])
        }
        if not catalog_components:
            raise HTTPException(
                status_code=400,
                detail="This uniform package has no components",
            )
        # ========================================================
        # VALIDATE REQUEST
        # ========================================================
        if not data.components:
            raise HTTPException(
                status_code=400,
                detail="At least one component is required",
            )
        requested_component_ids = set()
        for requested in data.components:
            # Prevent duplicate component entries
            if requested.component_id in requested_component_ids:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Component {requested.component_id} "
                        "was provided more than once"
                    ),
                )
            requested_component_ids.add(requested.component_id)
            component = catalog_components.get(requested.component_id)
            if not component:
                raise HTTPException(
                    status_code=400,
                    detail=(f"Invalid component: " f"{requested.component_id}"),
                )
            # ----------------------------------------------------
            # PENDING COMPONENT
            # ----------------------------------------------------
            if not requested.assigned:
                continue
            # ----------------------------------------------------
            # ASSIGNED COMPONENT VALIDATION
            # ----------------------------------------------------
            if not requested.inventory_id:
                raise HTTPException(
                    status_code=400,
                    detail=(f"Inventory is required for " f"{component['name']}"),
                )
            if not requested.size:
                raise HTTPException(
                    status_code=400,
                    detail=(f"Size is required for " f"{component['name']}"),
                )
            if requested.quantity < 1:
                raise HTTPException(
                    status_code=400,
                    detail=(f"Quantity must be at least 1 for " f"{component['name']}"),
                )
            # ----------------------------------------------------
            # INVENTORY
            # ----------------------------------------------------
            inventory = await db.uniform_inventory.find_one(
                {
                    "inventory_id": requested.inventory_id,
                    "catalog_id": data.catalog_id,
                    "component_id": requested.component_id,
                },
                {
                    "_id": 0,
                },
                session=session,
            )
            if not inventory:
                raise HTTPException(
                    status_code=404,
                    detail=(f"Inventory not found for " f"{component['name']}"),
                )
            # ----------------------------------------------------
            # SIZE
            # ----------------------------------------------------
            if requested.size != inventory.get("size"):
                raise HTTPException(
                    status_code=400,
                    detail=(f"Size mismatch for " f"{component['name']}"),
                )
            # ----------------------------------------------------
            # STOCK
            # ----------------------------------------------------
            available_quantity = inventory.get(
                "available_quantity",
                0,
            )
            if available_quantity < requested.quantity:
                raise HTTPException(
                    status_code=400,
                    detail=(
                        f"Not enough stock for "
                        f"{component['name']}. "
                        f"Available: {available_quantity}, "
                        f"Requested: {requested.quantity}"
                    ),
                )
        # ========================================================
        # DUPLICATE ACTIVE PACKAGE
        # ========================================================
        existing = await db.member_uniforms.find_one(
            {
                "user_id": data.user_id,
                "catalog_id": data.catalog_id,
                "assignment_status": {
                    "$in": [
                        "pending",
                        "partial",
                        "complete",
                    ],
                },
            },
            {
                "_id": 0,
            },
            session=session,
        )
        if existing:
            raise HTTPException(
                status_code=400,
                detail=("This uniform package is already " "assigned to this member"),
            )
        # ========================================================
        # BUILD ASSIGNMENT COMPONENTS
        # ========================================================
        assignment_components = []
        assigned_components = []
        mandatory_components = [
            component
            for component in catalog.get(
                "components",
                [],
            )
            if component.get(
                "is_mandatory",
                True,
            )
        ]
        for requested in data.components:
            component = catalog_components[requested.component_id]
            # ----------------------------------------------------
            # PENDING
            # ----------------------------------------------------
            if not requested.assigned:
                assignment_component = UniformAssignmentComponent(
                    component_id=component["component_id"],
                    inventory_id=None,
                    component_name=component["name"],
                    size=None,
                    assigned=False,
                    quantity=0,
                    paid=False,
                    condition_given="new",
                    status="pending",
                )
                assignment_components.append(assignment_component)
                continue
            # ----------------------------------------------------
            # ASSIGNED
            # ----------------------------------------------------
            inventory = await db.uniform_inventory.find_one(
                {
                    "inventory_id": requested.inventory_id,
                    "catalog_id": data.catalog_id,
                    "component_id": requested.component_id,
                },
                {
                    "_id": 0,
                },
                session=session,
            )
            assignment_component = UniformAssignmentComponent(
                component_id=component["component_id"],
                inventory_id=inventory["inventory_id"],
                component_name=component["name"],
                size=requested.size,
                assigned=True,
                quantity=requested.quantity,
                paid=requested.paid,
                condition_given=(requested.condition_given),
                status="assigned",
            )
            assignment_components.append(assignment_component)
            assigned_components.append(assignment_component)
        # ========================================================
        # MANDATORY COMPONENT STATUS
        # ========================================================
        assigned_component_ids = {
            component.component_id for component in assigned_components
        }
        mandatory_complete = all(
            component["component_id"] in assigned_component_ids
            for component in mandatory_components
        )
        if mandatory_complete:
            assignment_status = "complete"
        elif assigned_components:
            assignment_status = "partial"
        else:
            assignment_status = "pending"
        # ========================================================
        # PAYMENT STATUS
        # ========================================================
        if not assigned_components:
            payment_status = "unpaid"
        elif all(component.paid for component in assigned_components):
            payment_status = "paid"
        elif any(component.paid for component in assigned_components):
            payment_status = "partial"
        else:
            payment_status = "unpaid"
        # ========================================================
        # UPDATE INVENTORY
        # ========================================================
        #
        # All validation has already succeeded above.
        #
        if not assigned_components:
            raise HTTPException(400, "Select at least one assigned component")
        for component in assigned_components:
            if not component.inventory_id:
                continue
            result = await uniform_stock_write(
                {
                    "inventory_id": component.inventory_id,
                    "available_quantity": {
                        "$gte": component.quantity,
                    },
                },
                {
                    "$inc": {
                        "available_quantity": -component.quantity,
                        "assigned_quantity": component.quantity,
                    },
                    "$set": {
                        "updated_at": datetime.now(timezone.utc),
                    },
                },
                session=session,
            )
            if result.modified_count != 1:
                raise HTTPException(
                    status_code=400,
                    detail="Inventory changed or insufficient stock",
                )
        # ========================================================
        # CREATE ASSIGNMENT
        # ========================================================
        assignment = MemberUniform(
            user_id=data.user_id,
            catalog_id=data.catalog_id,
            uniform_name=catalog["name"],
            components=assignment_components,
            assignment_status=assignment_status,
            payment_status=payment_status,
            member_notes=data.member_notes,
            assigned_date=data.assigned_date,
            assigned_by=current_user.user_id,
            remarks=data.remarks,
        )
        await db.member_uniforms.insert_one(assignment.model_dump(), session=session)
        await queue_notice(
            "Uniform Assigned",
            f"{catalog['name']} has been assigned. Check uniform assignments.",
            {"user_id": data.user_id},
        )
        return assignment

    return await run_uniform_transaction(operation)


# ============================================================
# GET ASSIGNED UNIFORMS
# ============================================================
@api_router.get("/uniforms/assigned")
async def get_assigned_uniforms(
    current_user: User = Depends(get_current_user),
):
    """
    Get uniform assignments.
    Admin / permitted users:
        See assignments for all members.
    Normal members:
        See only their own assignments.
    """
    # --------------------------------------------------------
    # DETERMINE ACCESS
    # --------------------------------------------------------
    has_uniform_permission = False
    try:
        await require_permission(
            "uniforms",
            current_user,
        )
        has_uniform_permission = True
    except HTTPException:
        has_uniform_permission = False
    # --------------------------------------------------------
    # QUERY
    # --------------------------------------------------------
    query = {}
    if not has_uniform_permission:
        query = {
            "user_id": current_user.user_id,
        }
    assignments = (
        await db.member_uniforms.find(
            query,
            {
                "_id": 0,
            },
        )
        .sort(
            "assigned_date",
            -1,
        )
        .to_list(5000)
    )
    # --------------------------------------------------------
    # ADD MEMBER DETAILS
    # --------------------------------------------------------
    result = []
    for assignment in assignments:
        member = await db.users.find_one(
            {
                "user_id": assignment.get("user_id"),
            },
            {
                "_id": 0,
                "user_id": 1,
                "name": 1,
                "its_no": 1,
                "picture": 1,
            },
        )
        result.append(
            {
                **assignment,
                "member": member,
            }
        )
    return result


# ============================================================
# GET ASSIGNMENT DETAILS
# ============================================================
@api_router.get("/uniforms/assignment/{assignment_id}")
async def get_assignment_details(
    assignment_id: str,
    current_user: User = Depends(get_current_user),
):
    """
    Get complete details of one uniform assignment.
    Admin / permitted users:
        Can view any assignment.
    Normal members:
        Can view only their own assignment.
    """
    # --------------------------------------------------------
    # FIND ASSIGNMENT
    # --------------------------------------------------------
    assignment = await db.member_uniforms.find_one(
        {
            "assignment_id": assignment_id,
        },
        {
            "_id": 0,
        },
    )
    if not assignment:
        raise HTTPException(
            status_code=404,
            detail="Assignment not found",
        )
    # --------------------------------------------------------
    # PERMISSION / OWNERSHIP
    # --------------------------------------------------------
    has_uniform_permission = False
    try:
        await require_permission(
            "uniforms",
            current_user,
        )
        has_uniform_permission = True
    except HTTPException:
        has_uniform_permission = False
    # Normal member can only access their own assignment.
    if not has_uniform_permission:
        if assignment.get("user_id") != current_user.user_id:
            raise HTTPException(
                status_code=403,
                detail=("You can only view " "your own uniform assignment"),
            )
    # --------------------------------------------------------
    # MEMBER
    # --------------------------------------------------------
    member = await db.users.find_one(
        {
            "user_id": assignment.get("user_id"),
        },
        {
            "_id": 0,
            "user_id": 1,
            "name": 1,
            "its_no": 1,
            "picture": 1,
            "instrument": 1,
        },
    )
    # --------------------------------------------------------
    # CATALOG
    # --------------------------------------------------------
    catalog = await db.uniform_catalog.find_one(
        {
            "catalog_id": assignment.get("catalog_id"),
        },
        {
            "_id": 0,
        },
    )
    # --------------------------------------------------------
    # INVENTORY DETAILS FOR COMPONENTS
    # --------------------------------------------------------
    components = []
    for component in assignment.get(
        "components",
        [],
    ):
        component_data = {
            **component,
        }
        inventory_id = component.get("inventory_id")
        if inventory_id:
            inventory = await db.uniform_inventory.find_one(
                {
                    "inventory_id": inventory_id,
                },
                {
                    "_id": 0,
                    "inventory_id": 1,
                    "size": 1,
                    "available_quantity": 1,
                    "assigned_quantity": 1,
                    "repair_quantity": 1,
                    "damaged_quantity": 1,
                    "purchase_price": 1,
                    "minimum_stock": 1,
                },
            )
            component_data["inventory"] = inventory
        components.append(component_data)
    # --------------------------------------------------------
    # RESPONSE
    # --------------------------------------------------------
    return {
        **assignment,
        "member": member,
        "catalog": catalog,
        "components": components,
    }


# ============================================================
# MY UNIFORM HISTORY
# ============================================================
@api_router.get("/uniforms/my/history")
async def get_my_uniform_history(
    current_user: User = Depends(get_current_user),
):
    """
    Get the current member's complete uniform history.
    Includes:
        - pending
        - partial
        - complete
        - returned
    """
    assignments = (
        await db.member_uniforms.find(
            {
                "user_id": current_user.user_id,
            },
            {
                "_id": 0,
            },
        )
        .sort(
            "assigned_date",
            -1,
        )
        .to_list(5000)
    )
    return assignments


# ============================================================
# MY UNIFORMS
# ============================================================
@api_router.get("/uniforms/my")
async def get_my_uniforms(
    current_user: User = Depends(get_current_user),
):
    """
    Return only the uniforms assigned to the logged-in member.
    This endpoint is intentionally different from the admin/
    permitted inventory endpoint.
    A normal member can see:
        - their own uniform assignments
        - component names
        - sizes
        - assigned/pending/repair/returned status
        - payment status
        - mandatory status
        - assignment dates
        - remarks
    It never returns another member's assignments.
    """
    assignments = (
        await db.member_uniforms.find(
            {
                "user_id": current_user.user_id,
            },
            {
                "_id": 0,
            },
        )
        .sort(
            "assigned_date",
            -1,
        )
        .to_list(1000)
    )
    result = []
    for assignment in assignments:
        catalog = await db.uniform_catalog.find_one(
            {
                "catalog_id": assignment.get("catalog_id"),
            },
            {
                "_id": 0,
                "name": 1,
                "category": 1,
                "description": 1,
                "images": 1,
                "available_sizes": 1,
                "is_mandatory": 1,
            },
        )
        components = assignment.get(
            "components",
            [],
        )
        # ====================================================
        # COMPONENT COUNTS
        # ====================================================
        total_components = len(components)
        assigned_components = sum(
            1 for component in components if component.get("status") == "assigned"
        )
        pending_components = sum(
            1 for component in components if component.get("status") == "pending"
        )
        repair_components = sum(
            1 for component in components if component.get("status") == "repair"
        )
        returned_components = sum(
            1 for component in components if component.get("status") == "returned"
        )
        lost_components = sum(
            1 for component in components if component.get("status") == "lost"
        )
        damaged_components = sum(
            1 for component in components if component.get("status") == "damaged"
        )
        # ====================================================
        # PAYMENT COUNTS
        # ====================================================
        paid_components = sum(
            1 for component in components if component.get("paid") is True
        )
        unpaid_components = sum(
            1 for component in components if component.get("paid") is not True
        )
        # ====================================================
        # ASSIGNMENT STATUS
        # ====================================================
        if total_components == 0:
            assignment_status = "pending"
        elif assigned_components == total_components:
            assignment_status = "complete"
        elif assigned_components > 0:
            assignment_status = "partial"
        elif returned_components == total_components:
            assignment_status = "returned"
        elif lost_components + damaged_components == total_components:
            assignment_status = "returned"
        else:
            assignment_status = "pending"
        # ====================================================
        # PAYMENT STATUS
        # ====================================================
        if total_components == 0:
            payment_status = "unpaid"
        elif paid_components == total_components:
            payment_status = "paid"
        elif paid_components > 0:
            payment_status = "partial"
        else:
            payment_status = "unpaid"
        # ====================================================
        # RESPONSE
        # ====================================================
        result.append(
            {
                **assignment,
                "uniform_name": (
                    catalog.get("name")
                    if catalog
                    else assignment.get(
                        "uniform_name",
                        "",
                    )
                ),
                "category": (catalog.get("category") if catalog else None),
                "description": (catalog.get("description") if catalog else None),
                "images": (catalog.get("images", []) if catalog else []),
                "is_mandatory": (
                    catalog.get(
                        "is_mandatory",
                        False,
                    )
                    if catalog
                    else False
                ),
                "assignment_status": assignment_status,
                "payment_status": payment_status,
                "component_summary": {
                    "total": total_components,
                    "assigned": assigned_components,
                    "pending": pending_components,
                    "repair": repair_components,
                    "returned": returned_components,
                    "lost": lost_components,
                    "damaged": damaged_components,
                },
                "payment_summary": {
                    "paid": paid_components,
                    "unpaid": unpaid_components,
                },
            }
        )
    return result


# ============================================================
# MY UNIFORM DETAILS
# ============================================================
@api_router.get("/uniforms/my/{assignment_id}")
async def get_my_uniform_details(
    assignment_id: str,
    current_user: User = Depends(get_current_user),
):
    """
    Get detailed information for one uniform assignment.
    A member can only access their own assignment.
    """
    assignment = await db.member_uniforms.find_one(
        {
            "assignment_id": assignment_id,
            "user_id": current_user.user_id,
        },
        {
            "_id": 0,
        },
    )
    if not assignment:
        raise HTTPException(
            status_code=404,
            detail="Uniform assignment not found",
        )
    # --------------------------------------------------------
    # CATALOG
    # --------------------------------------------------------
    catalog = await db.uniform_catalog.find_one(
        {
            "catalog_id": assignment.get("catalog_id"),
        },
        {
            "_id": 0,
            "catalog_id": 1,
            "name": 1,
            "category": 1,
            "description": 1,
            "available_sizes": 1,
            "images": 1,
            "is_mandatory": 1,
        },
    )
    components = assignment.get(
        "components",
        [],
    )
    # --------------------------------------------------------
    # COMPONENT DETAILS
    # --------------------------------------------------------
    detailed_components = []
    for component in components:
        inventory = None
        inventory_id = component.get("inventory_id")
        if inventory_id:
            inventory = await db.uniform_inventory.find_one(
                {
                    "inventory_id": inventory_id,
                },
                {
                    "_id": 0,
                    "inventory_id": 1,
                    "catalog_id": 1,
                    "size": 1,
                    "purchase_price": 1,
                },
            )
        detailed_components.append(
            {
                **component,
                "inventory": inventory,
                "status": component.get(
                    "status",
                    "pending",
                ),
                "assigned": component.get(
                    "assigned",
                    False,
                ),
                "paid": component.get(
                    "paid",
                    False,
                ),
                "quantity": component.get(
                    "quantity",
                    1,
                ),
                "condition_given": component.get(
                    "condition_given",
                    "new",
                ),
                "condition_returned": component.get("condition_returned"),
            }
        )
    # --------------------------------------------------------
    # COMPONENT STATUS COUNTS
    # --------------------------------------------------------
    total = len(detailed_components)
    assigned_count = sum(
        1 for component in detailed_components if component["status"] == "assigned"
    )
    pending_count = sum(
        1 for component in detailed_components if component["status"] == "pending"
    )
    repair_count = sum(
        1 for component in detailed_components if component["status"] == "repair"
    )
    returned_count = sum(
        1 for component in detailed_components if component["status"] == "returned"
    )
    lost_count = sum(
        1 for component in detailed_components if component["status"] == "lost"
    )
    damaged_count = sum(
        1 for component in detailed_components if component["status"] == "damaged"
    )
    paid_count = sum(
        1 for component in detailed_components if component["paid"] is True
    )
    unpaid_count = total - paid_count
    # --------------------------------------------------------
    # STATUS
    # --------------------------------------------------------
    if total == 0:
        assignment_status = "pending"
    elif assigned_count == total:
        assignment_status = "complete"
    elif assigned_count > 0:
        assignment_status = "partial"
    elif returned_count == total:
        assignment_status = "returned"
    elif lost_count + damaged_count == total:
        assignment_status = "returned"
    else:
        assignment_status = "pending"
    # --------------------------------------------------------
    # PAYMENT STATUS
    # --------------------------------------------------------
    if total == 0:
        payment_status = "unpaid"
    elif paid_count == total:
        payment_status = "paid"
    elif paid_count > 0:
        payment_status = "partial"
    else:
        payment_status = "unpaid"
    # --------------------------------------------------------
    # RESPONSE
    # --------------------------------------------------------
    return {
        **assignment,
        "uniform_name": (
            catalog.get("name")
            if catalog
            else assignment.get(
                "uniform_name",
                "",
            )
        ),
        "category": (catalog.get("category") if catalog else None),
        "description": (catalog.get("description") if catalog else None),
        "images": (catalog.get("images", []) if catalog else []),
        "is_mandatory": (
            catalog.get(
                "is_mandatory",
                False,
            )
            if catalog
            else False
        ),
        "components": detailed_components,
        "assignment_status": assignment_status,
        "payment_status": payment_status,
        "component_summary": {
            "total": total,
            "assigned": assigned_count,
            "pending": pending_count,
            "repair": repair_count,
            "returned": returned_count,
            "lost": lost_count,
            "damaged": damaged_count,
        },
        "payment_summary": {
            "paid": paid_count,
            "unpaid": unpaid_count,
        },
    }


# ============================================================
# UNIFORM REPAIR ENDPOINTS
# ============================================================
@api_router.post("/uniforms/repair")
async def create_uniform_repair(
    data: CreateRepairRequest,
    current_user: User = Depends(get_current_user),
):
    async def operation(session, queue_notice):
        """
        Create a repair request for an assigned uniform component.
        Normal members:
            Can request repair only for their own uniforms.
        Admin / permitted uniform users:
            Can create repair requests for members.
        """
        # --------------------------------------------------------
        # FIND ASSIGNMENT
        # --------------------------------------------------------
        assignment = await db.member_uniforms.find_one(
            {
                "assignment_id": data.assignment_id,
            },
            {
                "_id": 0,
            },
            session=session,
        )
        if not assignment:
            raise HTTPException(
                status_code=404,
                detail="Uniform assignment not found",
            )
        # --------------------------------------------------------
        # PERMISSION / OWNERSHIP
        # --------------------------------------------------------
        is_admin = current_user.role == "admin"
        has_uniform_permission = False
        try:
            await require_permission("uniforms", current_user)
            has_uniform_permission = True
        except HTTPException:
            has_uniform_permission = False
        # Normal member can only request repair for own uniform.
        if not is_admin and not has_uniform_permission:
            if assignment.get("user_id") != current_user.user_id:
                raise HTTPException(
                    status_code=403,
                    detail="You can only request repair for your own uniform",
                )
        # --------------------------------------------------------
        # FIND COMPONENT
        # --------------------------------------------------------
        components = assignment.get("components", [])
        component = next(
            (
                item
                for item in components
                if item.get("component_id") == data.component_id
            ),
            None,
        )
        if not component:
            raise HTTPException(
                status_code=404,
                detail="Uniform component not found in assignment",
            )
        # --------------------------------------------------------
        # VALIDATE COMPONENT STATUS
        # --------------------------------------------------------
        if component.get("status") not in [
            "assigned",
        ]:
            raise HTTPException(
                status_code=400,
                detail="Only an assigned uniform can be sent for repair",
            )
        # --------------------------------------------------------
        # INVENTORY
        # --------------------------------------------------------
        inventory_id = component.get("inventory_id")
        if not inventory_id:
            raise HTTPException(
                status_code=400,
                detail="This uniform component is not linked to inventory",
            )
        inventory = await db.uniform_inventory.find_one(
            {
                "inventory_id": inventory_id,
            },
            {
                "_id": 0,
            },
            session=session,
        )
        if not inventory:
            raise HTTPException(
                status_code=404,
                detail="Inventory record not found",
            )
        # --------------------------------------------------------
        # PREVENT DUPLICATE ACTIVE REPAIR
        # --------------------------------------------------------
        existing = await db.uniform_repairs.find_one(
            {
                "assignment_id": data.assignment_id,
                "component_id": data.component_id,
                "status": {
                    "$in": [
                        "pending",
                        "in_progress",
                    ]
                },
            },
            session=session,
        )
        if existing:
            raise HTTPException(
                status_code=400,
                detail="A repair request already exists for this uniform component",
            )
        # --------------------------------------------------------
        # CREATE REPAIR
        # --------------------------------------------------------
        repair = UniformRepair(
            assignment_id=data.assignment_id,
            catalog_id=assignment["catalog_id"],
            component_id=data.component_id,
            inventory_id=inventory_id,
            user_id=assignment["user_id"],
            issue=data.issue.strip(),
            description=data.description.strip() if data.description else None,
            priority=data.priority.lower(),
            status="pending",
            created_by=current_user.user_id,
        )
        await db.uniform_repairs.insert_one(repair.model_dump(), session=session)
        # --------------------------------------------------------
        # MOVE COMPONENT TO REPAIR
        # --------------------------------------------------------
        quantity = component.get("quantity", 1)
        for item in components:
            if item.get("component_id") == data.component_id:
                item["status"] = "repair"
        await db.member_uniforms.update_one(
            {
                "assignment_id": data.assignment_id,
            },
            {
                "$set": {
                    "components": components,
                    "updated_at": datetime.now(timezone.utc),
                }
            },
            session=session,
        )
        # --------------------------------------------------------
        # UPDATE INVENTORY
        # --------------------------------------------------------
        await uniform_stock_write(
            {
                "inventory_id": inventory_id,
            },
            {
                "$inc": {
                    "assigned_quantity": -quantity,
                    "repair_quantity": quantity,
                },
                "$set": {
                    "updated_at": datetime.now(timezone.utc),
                },
            },
            session=session,
        )
        await queue_notice(
            "Uniform Repair Requested",
            "A uniform repair request was recorded.",
            manager_audience("uniforms", member_id=assignment["user_id"]),
        )
        return repair

    return await run_uniform_transaction(operation)


@api_router.get("/uniforms/repairs")
async def get_uniform_repairs(
    current_user: User = Depends(get_current_user),
):
    """Get all uniform repairs with assignment/member/inventory details."""
    await require_permission("uniforms", current_user)
    repairs = (
        await db.uniform_repairs.find(
            {},
            {"_id": 0},
        )
        .sort("created_at", -1)
        .to_list(5000)
    )
    result = []
    for repair in repairs:
        assignment = await db.member_uniforms.find_one(
            {
                "assignment_id": repair["assignment_id"],
            },
            {
                "_id": 0,
            },
        )
        member = None
        if assignment:
            member = await db.users.find_one(
                {
                    "user_id": assignment["user_id"],
                },
                {
                    "_id": 0,
                    "name": 1,
                    "its_no": 1,
                    "picture": 1,
                },
            )
        inventory = await db.uniform_inventory.find_one(
            {
                "inventory_id": repair["inventory_id"],
            },
            {
                "_id": 0,
            },
        )
        catalog = None
        if inventory:
            catalog = await db.uniform_catalog.find_one(
                {
                    "catalog_id": inventory["catalog_id"],
                },
                {
                    "_id": 0,
                    "name": 1,
                    "images": 1,
                    "category": 1,
                    "components": 1,
                },
            )
        # Find the specific component involved in this repair
        component = None
        if assignment:
            for item in assignment.get("components", []):
                if item.get("inventory_id") == repair["inventory_id"]:
                    component = item
                    break
        result.append(
            {
                **repair,
                "assignment": assignment,
                "member": member,
                "inventory": inventory,
                "catalog": catalog,
                "component": component,
            }
        )
    return result


@api_router.get("/uniforms/repair/{repair_id}")
async def get_repair_details(
    repair_id: str,
    current_user: User = Depends(get_current_user),
):
    """Get details of one uniform repair."""
    await require_permission("uniforms", current_user)
    repair = await db.uniform_repairs.find_one(
        {
            "repair_id": repair_id,
        },
        {
            "_id": 0,
        },
    )
    if not repair:
        raise HTTPException(
            status_code=404,
            detail="Repair not found",
        )
    assignment = await db.member_uniforms.find_one(
        {
            "assignment_id": repair["assignment_id"],
        },
        {
            "_id": 0,
        },
    )
    if not assignment:
        raise HTTPException(
            status_code=404,
            detail="Assignment not found",
        )
    inventory = await db.uniform_inventory.find_one(
        {
            "inventory_id": repair["inventory_id"],
        },
        {
            "_id": 0,
        },
    )
    if not inventory:
        raise HTTPException(
            status_code=404,
            detail="Inventory not found",
        )
    # Find the exact component being repaired
    component = None
    for item in assignment.get("components", []):
        if item.get("inventory_id") == repair["inventory_id"]:
            component = item
            break
    return {
        "repair": repair,
        "assignment": assignment,
        "inventory": inventory,
        "component": component,
    }


# ============================================================
# UPDATE UNIFORM REPAIR
# ============================================================
@api_router.put("/uniforms/repair/{repair_id}")
async def update_uniform_repair(
    repair_id: str,
    data: UpdateRepairRequest,
    current_user: User = Depends(get_current_user),
):
    async def operation(session, queue_notice):
        """
        Update an existing uniform repair.
        Admin / permitted uniform users can:
        - Change repair status
        - Set repair cost
        - Add remarks
        - Add resolution message
        - Set completed date
        The actual inventory movement is handled when the repair
        is completed through the complete endpoint.
        """
        await require_permission("uniforms", current_user)
        # --------------------------------------------------------
        # FIND REPAIR
        # --------------------------------------------------------
        repair = await db.uniform_repairs.find_one(
            {
                "repair_id": repair_id,
            },
            {
                "_id": 0,
            },
            session=session,
        )
        if not repair:
            raise HTTPException(
                status_code=404,
                detail="Repair not found",
            )
        # --------------------------------------------------------
        # VALIDATE STATUS
        # --------------------------------------------------------
        if repair.get("status") == "completed" and data.status != "completed":
            raise HTTPException(409, "Completed repairs cannot be reopened")
        allowed_statuses = {
            "pending",
            "in_progress",
            "completed",
        }
        if data.status not in allowed_statuses:
            raise HTTPException(
                status_code=400,
                detail=(
                    "Invalid repair status. " "Use pending, in_progress, or completed."
                ),
            )
        # --------------------------------------------------------
        # PREVENT MANUAL COMPLETION THROUGH THIS ENDPOINT
        # --------------------------------------------------------
        if data.status == "completed" and repair.get("status") != "completed":
            raise HTTPException(
                status_code=400,
                detail=(
                    "Use the complete repair action to mark " "a repair as completed."
                ),
            )
        # --------------------------------------------------------
        # BUILD UPDATE
        # --------------------------------------------------------
        update_data = {
            "status": data.status,
            "repair_cost": data.repair_cost or 0,
            "updated_at": datetime.now(timezone.utc),
        }
        if data.remarks is not None:
            update_data["notes"] = data.remarks.strip()
        if data.resolution_message is not None:
            update_data["resolution_message"] = data.resolution_message.strip()
        if data.completed_date is not None:
            update_data["completed_date"] = data.completed_date
        # --------------------------------------------------------
        # SAVE
        # --------------------------------------------------------
        await db.uniform_repairs.update_one(
            {
                "repair_id": repair_id,
            },
            {
                "$set": update_data,
            },
            session=session,
        )
        updated = await db.uniform_repairs.find_one(
            {
                "repair_id": repair_id,
            },
            {
                "_id": 0,
            },
            session=session,
        )
        if any(
            repair.get(k) != v
            for k, v in update_data.items()
            if k not in {"updated_at", "updated_by"}
        ):
            await queue_notice(
                "Uniform Repair Updated",
                "A uniform repair request was updated.",
                manager_audience("uniforms", member_id=repair["user_id"]),
            )
        return {
            "message": "Repair updated successfully",
            "repair": updated,
        }

    return await run_uniform_transaction(operation)


# ============================================================
# COMPLETE UNIFORM REPAIR
# ============================================================
@api_router.put("/uniforms/repair/complete/{repair_id}")
async def complete_uniform_repair(
    repair_id: str,
    data: Optional[UpdateRepairRequest] = None,
    current_user: User = Depends(get_current_user),
):
    async def operation(session, queue_notice):
        """
        Complete a uniform repair.
        This performs the actual workflow:
        Repair:
            pending / in_progress
                ↓
            completed
        Assignment component:
            repair
                ↓
            assigned
        Inventory:
            repair_quantity decreases
            assigned_quantity increases
        Also stores:
        - resolution message
        - repair cost
        - completed by
        - completed date
        """
        await require_permission("uniforms", current_user)
        # --------------------------------------------------------
        # FIND REPAIR
        # --------------------------------------------------------
        repair = await db.uniform_repairs.find_one(
            {
                "repair_id": repair_id,
            },
            {
                "_id": 0,
            },
            session=session,
        )
        if not repair:
            raise HTTPException(
                status_code=404,
                detail="Repair not found",
            )
        # --------------------------------------------------------
        # PREVENT DUPLICATE COMPLETION
        # --------------------------------------------------------
        if repair.get("status") == "completed":
            raise HTTPException(
                status_code=400,
                detail="Repair is already completed",
            )
        # --------------------------------------------------------
        # FIND ASSIGNMENT
        # --------------------------------------------------------
        assignment = await db.member_uniforms.find_one(
            {
                "assignment_id": repair["assignment_id"],
            },
            {
                "_id": 0,
            },
            session=session,
        )
        if not assignment:
            raise HTTPException(
                status_code=404,
                detail="Assignment not found",
            )
        # --------------------------------------------------------
        # FIND COMPONENT
        # --------------------------------------------------------
        components = assignment.get(
            "components",
            [],
        )
        repaired_component = None
        for component in components:
            if (
                component.get("component_id") == repair["component_id"]
                and component.get("status") == "repair"
            ):
                repaired_component = component
                break
        # --------------------------------------------------------
        # FALLBACK BY INVENTORY ID
        # --------------------------------------------------------
        if not repaired_component:
            for component in components:
                if (
                    component.get("inventory_id") == repair["inventory_id"]
                    and component.get("status") == "repair"
                ):
                    repaired_component = component
                    break
        if not repaired_component:
            raise HTTPException(
                status_code=404,
                detail=(
                    "Repair component not found in assignment "
                    "or it is no longer in repair status"
                ),
            )
        # --------------------------------------------------------
        # FIND INVENTORY
        # --------------------------------------------------------
        inventory = await db.uniform_inventory.find_one(
            {
                "inventory_id": repair["inventory_id"],
            },
            {
                "_id": 0,
            },
            session=session,
        )
        if not inventory:
            raise HTTPException(
                status_code=404,
                detail="Inventory not found",
            )
        # --------------------------------------------------------
        # QUANTITY
        # --------------------------------------------------------
        quantity = repaired_component.get(
            "quantity",
            1,
        )
        if quantity < 1:
            raise HTTPException(
                status_code=400,
                detail="Invalid repair quantity",
            )
        # --------------------------------------------------------
        # UPDATE COMPONENT
        # --------------------------------------------------------
        for component in components:
            if (
                component.get("component_id") == repaired_component.get("component_id")
                and component.get("status") == "repair"
            ):
                component["status"] = "assigned"
        # --------------------------------------------------------
        # UPDATE ASSIGNMENT
        # --------------------------------------------------------
        await db.member_uniforms.update_one(
            {
                "assignment_id": assignment["assignment_id"],
            },
            {
                "$set": {
                    "components": components,
                    "updated_at": datetime.now(timezone.utc),
                }
            },
            session=session,
        )
        # --------------------------------------------------------
        # UPDATE INVENTORY
        # --------------------------------------------------------
        await uniform_stock_write(
            {
                "inventory_id": repair["inventory_id"],
            },
            {
                "$inc": {
                    "repair_quantity": -quantity,
                    "assigned_quantity": quantity,
                },
                "$set": {
                    "updated_at": datetime.now(timezone.utc),
                },
            },
            session=session,
        )
        # --------------------------------------------------------
        # REPAIR COMPLETION DATA
        # --------------------------------------------------------
        completed_date = datetime.now(timezone.utc).strftime("%Y-%m-%d")
        repair_update = {
            "status": "completed",
            "completed_by": current_user.user_id,
            "completed_date": completed_date,
            "updated_at": datetime.now(timezone.utc),
        }
        # --------------------------------------------------------
        # OPTIONAL COMPLETION MESSAGE / COST
        # --------------------------------------------------------
        if data is not None:
            if data.repair_cost is not None:
                repair_update["repair_cost"] = data.repair_cost
            if data.remarks is not None:
                repair_update["notes"] = data.remarks.strip()
            if data.resolution_message is not None:
                repair_update["resolution_message"] = data.resolution_message.strip()
            if data.completed_date:
                repair_update["completed_date"] = data.completed_date
        # --------------------------------------------------------
        # SAVE REPAIR
        # --------------------------------------------------------
        await db.uniform_repairs.update_one(
            {
                "repair_id": repair_id,
            },
            {
                "$set": repair_update,
            },
            session=session,
        )
        # --------------------------------------------------------
        # RETURN
        # --------------------------------------------------------
        updated_repair = await db.uniform_repairs.find_one(
            {
                "repair_id": repair_id,
            },
            {
                "_id": 0,
            },
            session=session,
        )
        await queue_notice(
            "Uniform Repair Completed",
            "A uniform repair was completed.",
            manager_audience("uniforms", member_id=repair["user_id"]),
        )
        return {
            "message": "Repair completed successfully",
            "repair_id": repair_id,
            "inventory_id": repair["inventory_id"],
            "quantity": quantity,
            "repair": updated_repair,
        }

    return await run_uniform_transaction(operation)


@api_router.delete("/uniforms/repair/{repair_id}")
async def delete_uniform_repair(
    repair_id: str,
    current_user: User = Depends(require_admin),
):
    async def operation(session, queue_notice):
        """Delete a uniform repair."""
        repair = await db.uniform_repairs.find_one(
            {
                "repair_id": repair_id,
            },
            session=session,
        )
        if not repair:
            raise HTTPException(
                status_code=404,
                detail="Repair not found",
            )
        if repair.get("status") != "completed":
            raise HTTPException(
                status_code=400,
                detail="Only completed repairs may be deleted",
            )
        await db.uniform_repairs.delete_one(
            {
                "repair_id": repair_id,
            },
            session=session,
        )
        await queue_notice(
            "Uniform Repair Removed",
            "A uniform repair record was removed.",
            manager_audience("uniforms", member_id=repair["user_id"]),
        )
        return {
            "message": "Repair deleted successfully",
        }

    return await run_uniform_transaction(operation)


# ============================================================
# MY REPAIR REQUESTS
# ============================================================
@api_router.get("/uniforms/my/repairs")
async def get_my_uniform_repairs(
    current_user: User = Depends(get_current_user),
):
    """
    Get repair requests belonging only to the logged-in member.
    Normal members can see:
        - their repair requests
        - uniform/package name
        - component name
        - issue
        - description
        - priority
        - repair status
        - repair cost
        - resolution message
        - dates
    """
    repairs = (
        await db.uniform_repairs.find(
            {
                "user_id": current_user.user_id,
            },
            {
                "_id": 0,
            },
        )
        .sort(
            "created_at",
            -1,
        )
        .to_list(1000)
    )
    result = []
    for repair in repairs:
        catalog = await db.uniform_catalog.find_one(
            {
                "catalog_id": repair.get("catalog_id"),
            },
            {
                "_id": 0,
                "name": 1,
                "category": 1,
                "images": 1,
            },
        )
        assignment = await db.member_uniforms.find_one(
            {
                "assignment_id": repair.get("assignment_id"),
                "user_id": current_user.user_id,
            },
            {
                "_id": 0,
                "assignment_id": 1,
                "uniform_name": 1,
                "components": 1,
            },
        )
        component = None
        if assignment:
            for item in assignment.get(
                "components",
                [],
            ):
                if item.get("component_id") == repair.get("component_id"):
                    component = item
                    break
        result.append(
            {
                **repair,
                "uniform_name": (
                    catalog.get("name")
                    if catalog
                    else repair.get(
                        "uniform_name",
                        "",
                    )
                ),
                "category": (catalog.get("category") if catalog else None),
                "images": (catalog.get("images", []) if catalog else []),
                "component": component,
            }
        )
    return result


# ============================================================
# MY REPAIR DETAILS
# ============================================================
@api_router.get("/uniforms/my/repairs/{repair_id}")
async def get_my_uniform_repair_details(
    repair_id: str,
    current_user: User = Depends(get_current_user),
):
    """
    Get one repair request belonging to the logged-in member.
    Ownership is enforced directly in the database query.
    """
    repair = await db.uniform_repairs.find_one(
        {
            "repair_id": repair_id,
            "user_id": current_user.user_id,
        },
        {
            "_id": 0,
        },
    )
    if not repair:
        raise HTTPException(
            status_code=404,
            detail="Repair request not found",
        )
    assignment = await db.member_uniforms.find_one(
        {
            "assignment_id": repair.get("assignment_id"),
            "user_id": current_user.user_id,
        },
        {
            "_id": 0,
        },
    )
    if not assignment:
        raise HTTPException(
            status_code=404,
            detail="Uniform assignment not found",
        )
    catalog = await db.uniform_catalog.find_one(
        {
            "catalog_id": repair.get("catalog_id"),
        },
        {
            "_id": 0,
        },
    )
    component = None
    for item in assignment.get(
        "components",
        [],
    ):
        if item.get("component_id") == repair.get("component_id"):
            component = item
            break
    return {
        "repair": repair,
        "uniform": {
            "catalog_id": assignment.get("catalog_id"),
            "name": (
                catalog.get("name")
                if catalog
                else assignment.get(
                    "uniform_name",
                    "",
                )
            ),
            "category": (catalog.get("category") if catalog else None),
            "images": (catalog.get("images", []) if catalog else []),
        },
        "component": component,
        "assignment": assignment,
    }


# ============= UNIFORM PURCHASE ENDPOINTS =============
@api_router.post("/uniforms/purchase")
async def purchase_uniform_stock(
    data: UniformPurchase,
    current_user: User = Depends(get_current_user),
):
    async def operation(session, queue_notice):
        """Purchase new stock for a specific uniform component and size."""
        await require_permission("uniforms", current_user)
        # --------------------------------------------------------
        # CATALOG
        # --------------------------------------------------------
        catalog = await db.uniform_catalog.find_one(
            {
                "catalog_id": data.catalog_id,
                "active": True,
            },
            {
                "_id": 0,
            },
            session=session,
        )
        if not catalog:
            raise HTTPException(
                status_code=404,
                detail="Uniform catalog not found",
            )
        # --------------------------------------------------------
        # COMPONENT
        # --------------------------------------------------------
        component = next(
            (
                component
                for component in catalog.get("components", [])
                if component.get("component_id") == data.component_id
            ),
            None,
        )
        if not component:
            raise HTTPException(
                status_code=404,
                detail="Uniform component not found in this catalog",
            )
        # --------------------------------------------------------
        # INVENTORY
        # --------------------------------------------------------
        inventory = await db.uniform_inventory.find_one(
            {
                "inventory_id": data.inventory_id,
                "catalog_id": data.catalog_id,
                "component_id": data.component_id,
                "size": data.size,
            },
            session=session,
        )
        if not inventory:
            raise HTTPException(
                status_code=404,
                detail=(
                    f"Inventory not found for "
                    f"{component.get('name', 'component')} "
                    f"size {data.size}"
                ),
            )
        # --------------------------------------------------------
        # VALIDATE QUANTITY
        # --------------------------------------------------------
        if data.quantity < 1:
            raise HTTPException(
                status_code=400,
                detail="Purchase quantity must be at least 1",
            )
        # --------------------------------------------------------
        # VALIDATE PRICE
        # --------------------------------------------------------
        if data.price_per_item < 0:
            raise HTTPException(
                status_code=400,
                detail="Price per item cannot be negative",
            )
        expected_total = round(
            data.price_per_item * data.quantity,
            2,
        )
        # Do not trust an incorrect total sent by frontend.
        purchase_total_price = expected_total
        # --------------------------------------------------------
        # CREATE PURCHASE RECORD
        # --------------------------------------------------------
        purchase = data.model_dump()
        purchase["total_price"] = purchase_total_price
        purchase["purchased_by"] = current_user.user_id
        purchase["created_at"] = datetime.now(timezone.utc)
        await db.uniform_purchases.insert_one(purchase, session=session)
        # --------------------------------------------------------
        # UPDATE INVENTORY
        # --------------------------------------------------------
        result = await uniform_stock_write(
            {
                "inventory_id": inventory["inventory_id"],
            },
            {
                "$inc": {
                    "total_quantity": data.quantity,
                    "available_quantity": data.quantity,
                },
                "$set": {
                    "updated_at": datetime.now(timezone.utc),
                },
            },
            session=session,
        )
        if result.modified_count != 1:
            # Roll back purchase if inventory update failed.
            await db.uniform_purchases.delete_one(
                {
                    "purchase_id": purchase["purchase_id"],
                },
                session=session,
            )
            raise HTTPException(
                status_code=500,
                detail="Failed to update inventory after purchase",
            )
        await queue_notice(
            "Uniform Stock Purchased",
            "A uniform stock purchase was recorded.",
            manager_audience("uniforms"),
        )
        return {
            "message": "Purchase added successfully",
            "purchase_id": purchase["purchase_id"],
            "inventory_id": inventory["inventory_id"],
            "component_id": data.component_id,
            "quantity_added": data.quantity,
            "total_price": purchase_total_price,
        }

    return await run_uniform_transaction(operation)


# ============================================================
# GET UNIFORM PURCHASE HISTORY
# ============================================================
@api_router.get("/uniforms/purchases")
async def get_uniform_purchases(
    current_user: User = Depends(get_current_user),
):
    """
    Get uniform purchase history.
    Admin / permitted uniform users only.
    Includes catalog and component information.
    """
    await require_permission("uniforms", current_user)
    purchases = (
        await db.uniform_purchases.find(
            {},
            {
                "_id": 0,
            },
        )
        .sort(
            "purchase_date",
            -1,
        )
        .to_list(5000)
    )
    result = []
    for purchase in purchases:
        # ----------------------------------------------------
        # CATALOG
        # ----------------------------------------------------
        catalog = await db.uniform_catalog.find_one(
            {
                "catalog_id": purchase.get("catalog_id"),
            },
            {
                "_id": 0,
                "catalog_id": 1,
                "name": 1,
                "category": 1,
                "images": 1,
                "components": 1,
            },
        )
        # ----------------------------------------------------
        # COMPONENT
        # ----------------------------------------------------
        component = None
        if catalog:
            for item in catalog.get(
                "components",
                [],
            ):
                if item.get("component_id") == purchase.get("component_id"):
                    component = item
                    break
        # ----------------------------------------------------
        # INVENTORY
        # ----------------------------------------------------
        inventory = await db.uniform_inventory.find_one(
            {
                "inventory_id": purchase.get("inventory_id"),
            },
            {
                "_id": 0,
                "inventory_id": 1,
                "size": 1,
                "total_quantity": 1,
                "available_quantity": 1,
                "assigned_quantity": 1,
                "repair_quantity": 1,
                "damaged_quantity": 1,
            },
        )
        # ----------------------------------------------------
        # RESULT
        # ----------------------------------------------------
        result.append(
            {
                **purchase,
                "uniform_name": (catalog.get("name") if catalog else ""),
                "category": (catalog.get("category") if catalog else ""),
                "uniform_image": (catalog.get("image") if catalog else None),
                "component_name": (component.get("name") if component else ""),
                "component": component,
                "inventory": inventory,
            }
        )
    return result


# ============================================================
# GET PURCHASE DETAILS
# ============================================================
@api_router.get("/uniforms/purchase/{purchase_id}")
async def get_purchase_details(
    purchase_id: str,
    current_user: User = Depends(get_current_user),
):
    """
    Get complete details of one uniform purchase.
    Admin / permitted uniform users only.
    """
    await require_permission("uniforms", current_user)
    # --------------------------------------------------------
    # PURCHASE
    # --------------------------------------------------------
    purchase = await db.uniform_purchases.find_one(
        {
            "purchase_id": purchase_id,
        },
        {
            "_id": 0,
        },
    )
    if not purchase:
        raise HTTPException(
            status_code=404,
            detail="Purchase not found",
        )
    # --------------------------------------------------------
    # CATALOG
    # --------------------------------------------------------
    catalog = await db.uniform_catalog.find_one(
        {
            "catalog_id": purchase.get("catalog_id"),
        },
        {
            "_id": 0,
        },
    )
    # --------------------------------------------------------
    # COMPONENT
    # --------------------------------------------------------
    component = None
    if catalog:
        for item in catalog.get(
            "components",
            [],
        ):
            if item.get("component_id") == purchase.get("component_id"):
                component = item
                break
    # --------------------------------------------------------
    # INVENTORY
    # --------------------------------------------------------
    inventory = await db.uniform_inventory.find_one(
        {
            "inventory_id": purchase.get("inventory_id"),
        },
        {
            "_id": 0,
        },
    )
    # --------------------------------------------------------
    # RESPONSE
    # --------------------------------------------------------
    return {
        "purchase": purchase,
        "catalog": catalog,
        "component": component,
        "inventory": inventory,
    }


# ============================================================
# GENERAL INVENTORY - INSTRUMENTS / OTHERS
# ============================================================

INVENTORY_CATEGORIES = {"instrument", "other"}


def normalize_inventory_category(category: str) -> str:
    value = (category or "").strip().lower()
    if value not in INVENTORY_CATEGORIES:
        raise HTTPException(
            status_code=400, detail="Category must be 'instrument' or 'other'"
        )
    return value


@api_router.get("/inventory")
async def get_inventory_items(
    category: Optional[str] = None, current_user: User = Depends(get_current_user)
):
    query = {"active": True}
    if category is not None:
        query["category"] = normalize_inventory_category(category)
    return (
        await db.inventory_items.find(query, {"_id": 0}).sort("name", 1).to_list(None)
    )


@api_router.get("/inventory/my")
async def get_my_inventory_assignments(current_user: User = Depends(get_current_user)):
    assignments = (
        await db.inventory_assignments.find(
            {"user_id": current_user.user_id}, {"_id": 0}
        )
        .sort("assigned_date", -1)
        .to_list(None)
    )
    result = []
    for assignment in assignments:
        item = await db.inventory_items.find_one(
            {"item_id": assignment.get("item_id")}, {"_id": 0}
        )
        result.append({**assignment, "item": item})
    return result


@api_router.get("/inventory/assigned")
async def get_assigned_inventory(current_user: User = Depends(get_current_user)):
    await require_permission("inventory", current_user)
    assignments = (
        await db.inventory_assignments.find({}, {"_id": 0})
        .sort("assigned_date", -1)
        .to_list(None)
    )
    result = []
    for assignment in assignments:
        item = await db.inventory_items.find_one(
            {"item_id": assignment.get("item_id")}, {"_id": 0}
        )
        member = await db.users.find_one(
            {"user_id": assignment.get("user_id")},
            {"_id": 0, "user_id": 1, "name": 1, "its_no": 1, "picture": 1},
        )
        result.append({**assignment, "item": item, "member": member})
    return result


@api_router.get("/inventory/{item_id}")
async def get_inventory_item(
    item_id: str, current_user: User = Depends(get_current_user)
):
    item = await db.inventory_items.find_one({"item_id": item_id}, {"_id": 0})
    if not item:
        raise HTTPException(status_code=404, detail="Inventory item not found")
    return item


@api_router.post("/inventory")
async def create_inventory_item(
    data: CreateInventoryItemRequest, current_user: User = Depends(get_current_user)
):
    await require_permission("inventory", current_user)
    category = normalize_inventory_category(data.category)
    name = data.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Item name cannot be empty")
    now = datetime.now(timezone.utc)
    item = InventoryItem(
        name=name,
        category=category,
        description=data.description,
        images=data.images,
        total_quantity=data.total_quantity,
        available_quantity=data.total_quantity,
        assigned_quantity=0,
        repair_quantity=0,
        not_usable_quantity=0,
        condition=data.condition,
        active=True,
        created_by=current_user.user_id,
        created_at=now,
        updated_at=now,
    )
    await db.inventory_items.insert_one(item.model_dump())

    try:
        await notify_all_users(
            "New Inventory Item", f"{item.name} has been added to inventory."
        )
    except Exception:
        logger.exception("Inventory creation notification failed after commit")

    return item


def inventory_stock(item):
    fields = (
        "total_quantity",
        "available_quantity",
        "assigned_quantity",
        "repair_quantity",
        "not_usable_quantity",
    )
    values = [item.get(key, 0) for key in fields]
    if any(type(value) is not int or value < 0 for value in values) or values[0] != sum(
        values[1:]
    ):
        raise HTTPException(409, "Inventory stock is inconsistent; contact admin")
    return values


async def inventory_transaction(operation):
    async with await client.start_session() as session:
        return await session.with_transaction(operation)


@api_router.put("/inventory/{item_id}")
async def update_inventory_item(
    item_id: str,
    data: UpdateInventoryItemRequest,
    current_user: User = Depends(get_current_user),
):
    await require_permission("inventory", current_user)
    if data.active is not None:
        await require_admin(current_user)

    async def mutate(session):
        item = await db.inventory_items.find_one({"item_id": item_id}, session=session)
        if not item:
            raise HTTPException(404, "Inventory item not found")
        total, available, assigned, repair, unusable = inventory_stock(item)
        updates = data.model_dump(exclude_none=True)
        if "name" in updates:
            updates["name"] = updates["name"].strip()
            if not updates["name"]:
                raise HTTPException(400, "Item name cannot be empty")
        if "category" in updates:
            updates["category"] = normalize_inventory_category(updates["category"])
        if updates.get("active") is False:
            if assigned + repair + unusable or await db.inventory_assignments.find_one(
                {"item_id": item_id, "status": "assigned"}, session=session
            ):
                raise HTTPException(409, "Cannot deactivate reserved stock")
        if data.total_quantity is not None:
            reserved = assigned + repair + unusable
            if data.total_quantity < reserved:
                raise HTTPException(
                    400, "Total quantity cannot be less than reserved stock"
                )
            updates["available_quantity"] = data.total_quantity - reserved
        if updates:
            updates["updated_at"] = datetime.now(timezone.utc)
            await db.inventory_items.update_one(
                {"_id": item["_id"]}, {"$set": updates}, session=session
            )
        return {k: v for k, v in {**item, **updates}.items() if k != "_id"}, any(
            item.get(k) != v for k, v in updates.items() if k != "updated_at"
        )

    updated, changed = await inventory_transaction(mutate)
    if changed:
        try:
            await notify_all_users(
                "Inventory Item Updated", f"{updated['name']} has been updated."
            )
        except Exception:
            logger.exception("Inventory update notification failed after commit")
    return updated


@api_router.delete("/inventory/{item_id}")
async def delete_inventory_item(
    item_id: str, current_user: User = Depends(get_current_user)
):
    await require_admin(current_user)

    async def mutate(session):
        item = await db.inventory_items.find_one({"item_id": item_id}, session=session)
        if not item:
            raise HTTPException(404, "Inventory item not found")
        _, _, assigned, repair, unusable = inventory_stock(item)
        if assigned + repair + unusable or await db.inventory_assignments.find_one(
            {"item_id": item_id, "status": "assigned"}, session=session
        ):
            raise HTTPException(400, "Cannot delete an item while stock is reserved")
        await db.inventory_items.update_one(
            {"_id": item["_id"]},
            {"$set": {"active": False, "updated_at": datetime.now(timezone.utc)}},
            session=session,
        )
        if item.get("active") is not False:
            await queue_notifications(
                "Inventory Item Removed",
                f"{item['name']} was removed from inventory.",
                {},
                session=session,
            )
        return {"message": "Inventory item deleted successfully"}

    return await inventory_transaction(mutate)


@api_router.post("/inventory/{item_id}/assign")
async def assign_inventory_item(
    item_id: str,
    data: AssignInventoryItemRequest,
    current_user: User = Depends(get_current_user),
):
    await require_permission("inventory", current_user)
    try:
        if (
            datetime.strptime(data.assigned_date, "%Y-%m-%d").date().isoformat()
            != data.assigned_date
        ):
            raise ValueError
    except ValueError:
        raise HTTPException(422, "Invalid assignment date")
    assignment = InventoryAssignment(
        item_id=item_id,
        user_id=data.user_id,
        quantity=data.quantity,
        assigned_by=current_user.user_id,
        assigned_date=data.assigned_date,
        remarks=data.remarks,
    )

    async def mutate(session):
        item = await db.inventory_items.find_one(
            {"item_id": item_id, "active": True}, session=session
        )
        if not item:
            raise HTTPException(404, "Active inventory item not found")
        _, available, _, _, _ = inventory_stock(item)
        if not await db.users.find_one({"user_id": data.user_id}, session=session):
            raise HTTPException(404, "Member not found")
        if await db.inventory_assignments.find_one(
            {"item_id": item_id, "user_id": data.user_id, "status": "assigned"},
            session=session,
        ):
            raise HTTPException(400, "This item is already assigned to this member")
        if available < data.quantity:
            raise HTTPException(400, "Not enough stock available")
        await db.inventory_items.update_one(
            {"_id": item["_id"]},
            {
                "$inc": {
                    "available_quantity": -data.quantity,
                    "assigned_quantity": data.quantity,
                },
                "$set": {"updated_at": datetime.now(timezone.utc)},
            },
            session=session,
        )
        await db.inventory_assignments.insert_one(
            assignment.model_dump(), session=session
        )
        await queue_member_notice(
            data.user_id,
            "Inventory Assigned",
            f"{item['name']} was assigned to you.",
            session=session,
        )
        return assignment

    return await inventory_transaction(mutate)


@api_router.put("/inventory/assignment/{assignment_id}/return")
async def return_inventory_assignment(
    assignment_id: str, current_user: User = Depends(get_current_user)
):
    try:
        await require_permission("inventory", current_user)
        manager = True
    except HTTPException:
        manager = False

    async def mutate(session):
        assignment = await db.inventory_assignments.find_one(
            {"assignment_id": assignment_id}, session=session
        )
        if not assignment:
            raise HTTPException(404, "Inventory assignment not found")
        if not manager and assignment.get("user_id") != current_user.user_id:
            raise HTTPException(403, "You can only return your own assignment")
        if assignment.get("status") != "assigned":
            raise HTTPException(400, "Inventory is not currently assigned")
        quantity = assignment.get("quantity")
        item = await db.inventory_items.find_one(
            {"item_id": assignment.get("item_id")}, session=session
        )
        if not item or type(quantity) is not int or quantity <= 0:
            raise HTTPException(409, "Invalid assignment stock; contact admin")
        _, _, assigned, _, _ = inventory_stock(item)
        if assigned < quantity:
            raise HTTPException(409, "Assigned stock is inconsistent; contact admin")
        now = datetime.now(timezone.utc)
        await db.inventory_items.update_one(
            {"_id": item["_id"]},
            {
                "$inc": {
                    "assigned_quantity": -quantity,
                    "available_quantity": quantity,
                },
                "$set": {"updated_at": now},
            },
            session=session,
        )
        await db.inventory_assignments.update_one(
            {"_id": assignment["_id"]},
            {
                "$set": {
                    "status": "returned",
                    "updated_at": now,
                    "return_date": now.astimezone(
                        timezone(timedelta(hours=5, minutes=30))
                    )
                    .date()
                    .isoformat(),
                    "returned_by": current_user.user_id,
                }
            },
            session=session,
        )
        await queue_notifications(
            "Inventory Returned",
            f"A return of {item['name']} was recorded.",
            manager_audience("inventory", member_id=assignment["user_id"]),
            session=session,
        )
        return {"message": "Inventory returned successfully"}

    return await inventory_transaction(mutate)


# ============= UNIFORM DASHBOARD ANALYTICS =============
@api_router.get("/uniforms/dashboard")
async def get_uniform_dashboard(
    current_user: User = Depends(get_current_user),
):
    """Uniform Dashboard"""
    await require_permission("uniforms", current_user)
    inventory = await db.uniform_inventory.find(
        {},
        {"_id": 0},
    ).to_list(5000)
    repairs = await db.uniform_repairs.find(
        {},
        {"_id": 0},
    ).to_list(5000)
    purchases = await db.uniform_purchases.find(
        {},
        {"_id": 0},
    ).to_list(5000)
    assignments = await db.member_uniforms.find(
        {},
        {"_id": 0},
    ).to_list(5000)
    total_items = len(inventory)
    total_stock = sum(i["total_quantity"] for i in inventory)
    available_stock = sum(i["available_quantity"] for i in inventory)
    assigned_stock = sum(i["assigned_quantity"] for i in inventory)
    repair_stock = sum(i["repair_quantity"] for i in inventory)
    damaged_stock = sum(i["damaged_quantity"] for i in inventory)
    total_inventory_value = sum(
        (i.get("purchase_price") or 0) * (i.get("total_quantity") or 0)
        for i in inventory
    )
    total_purchase_cost = sum(p["total_price"] for p in purchases)
    pending_repairs = len([r for r in repairs if r["status"] != "completed"])
    completed_repairs = len([r for r in repairs if r["status"] == "completed"])
    total_repair_cost = sum(r.get("repair_cost") or 0 for r in repairs)
    low_stock = []
    out_of_stock = []
    for item in inventory:
        catalog = await db.uniform_catalog.find_one({"catalog_id": item["catalog_id"]})
        name = catalog["name"] if catalog else "Unknown"
        if item["available_quantity"] <= 0:
            out_of_stock.append(
                {
                    "inventory_id": item["inventory_id"],
                    "uniform_name": name,
                    "size": item["size"],
                }
            )
        elif item["available_quantity"] <= item["minimum_stock"]:
            low_stock.append(
                {
                    "inventory_id": item["inventory_id"],
                    "uniform_name": name,
                    "size": item["size"],
                    "available": item["available_quantity"],
                    "minimum": item["minimum_stock"],
                }
            )
    return {
        "summary": {
            "inventory_items": total_items,
            "total_stock": total_stock,
            "available_stock": available_stock,
            "assigned_stock": assigned_stock,
            "repair_stock": repair_stock,
            "damaged_stock": damaged_stock,
            "inventory_value": total_inventory_value,
            "purchase_cost": total_purchase_cost,
            "repair_cost": total_repair_cost,
            "pending_repairs": pending_repairs,
            "completed_repairs": completed_repairs,
            "assignments": len(assignments),
        },
        "alerts": {
            "low_stock": low_stock,
            "out_of_stock": out_of_stock,
        },
    }


# ============= ADMIN - TAG MANAGEMENT =============

# ============= POSITION / TAG MANAGEMENT =============

DEFAULT_POSITION_TAGS = [
    {
        "name": "Captain",
        "value": "captain",
        "color": "#FFD700",
    },
    {
        "name": "Vice Captain",
        "value": "vice_captain",
        "color": "#A3E635",
    },
    {
        "name": "Leader",
        "value": "leader",
        "color": "#00D084",
    },
    {
        "name": "Group Leader",
        "value": "group_leader",
        "color": "#2979FF",
    },
    {
        "name": "Band InCharge",
        "value": "band_in_charge",
        "color": "#FF9100",
    },
    {
        "name": "Instrument InCharge",
        "value": "instrument_in_charge",
        "color": "#B44DFF",
    },
    {
        "name": "Trainer",
        "value": "trainer",
        "color": "#00D9F5",
    },
    {
        "name": "Secretary",
        "value": "secretary",
        "color": "#FF1493",
    },
    {
        "name": "Joint Secretary",
        "value": "joint_secretary",
        "color": "#FF5252",
    },
    {
        "name": "Member",
        "value": "member",
        "color": "#C4B5FD",
    },
]


@api_router.get("/tags")
async def get_position_tags(
    current_user: User = Depends(get_current_user),
):
    """Get all active position tags."""

    tags = (
        await db.position_tags.find({"active": True}, {"_id": 0})
        .sort("name", 1)
        .to_list(100)
    )

    # Create default positions the first time the system is used.
    now = datetime.now(timezone.utc)

    existing_values = {
        tag["value"]
        for tag in await db.position_tags.find({}, {"_id": 0, "value": 1}).to_list(1000)
    }

    missing_documents = []

    for item in DEFAULT_POSITION_TAGS:
        if item["value"] not in existing_values:
            tag = PositionTag(
                name=item["name"],
                value=item["value"],
                color=item["color"],
                created_by="system",
                created_at=now,
                updated_at=now,
            )
            missing_documents.append(tag.model_dump())

    if missing_documents:
        await db.position_tags.insert_many(missing_documents)

    tags = (
        await db.position_tags.find({"active": True}, {"_id": 0})
        .sort("name", 1)
        .to_list(100)
    )

    return tags


@api_router.post("/admin/tags")
async def create_position_tag(
    data: CreatePositionTagRequest,
    admin: User = Depends(require_admin),
):
    """Create a new position tag. Admin only."""

    name = data.name.strip()

    if not name:
        raise HTTPException(
            status_code=400,
            detail="Position name cannot be empty",
        )

    value = name.lower().strip()
    value = "_".join(value.split())

    existing = await db.position_tags.find_one({"value": value})

    if existing:
        raise HTTPException(
            status_code=400,
            detail="A position with this name already exists",
        )

    now = datetime.now(timezone.utc)

    tag = PositionTag(
        name=name,
        value=value,
        color=data.color.strip() or "#5B4FCE",
        created_by=admin.user_id,
        created_at=now,
        updated_at=now,
    )

    await db.position_tags.insert_one(tag.model_dump())

    await notify_after_commit(
        "Position Added",
        f"The {tag.name} position was created.",
        manager_audience("members"),
    )
    return {
        "message": "Position created successfully",
        "tag": tag.model_dump(),
    }


@api_router.put("/admin/tags/{tag_id}")
async def update_position_tag(
    tag_id: str,
    data: UpdatePositionTagRequest,
    admin: User = Depends(require_admin),
):
    """Update a position tag. Admin only."""

    existing = await db.position_tags.find_one({"tag_id": tag_id})

    if not existing:
        raise HTTPException(
            status_code=404,
            detail="Position not found",
        )

    update_data = {}

    if data.name is not None:
        name = data.name.strip()

        if not name:
            raise HTTPException(
                status_code=400,
                detail="Position name cannot be empty",
            )

        update_data["name"] = name

    if data.color is not None:
        update_data["color"] = data.color.strip() or "#5B4FCE"

    if data.active is not None:
        update_data["active"] = data.active

    update_data["updated_at"] = datetime.now(timezone.utc)

    await db.position_tags.update_one(
        {"tag_id": tag_id},
        {"$set": update_data},
    )

    updated = await db.position_tags.find_one(
        {"tag_id": tag_id},
        {"_id": 0},
    )

    if any(existing.get(k) != v for k, v in update_data.items() if k != "updated_at"):
        audience = manager_audience("members")
        audience["$or"].append({"tag": existing["value"]})
        await notify_after_commit(
            "Position Updated", f"The {updated['name']} position was updated.", audience
        )
    return {
        "message": "Position updated successfully",
        "tag": updated,
    }


@api_router.delete("/admin/tags/{tag_id}")
async def delete_position_tag(
    tag_id: str,
    admin: User = Depends(require_admin),
):
    """Delete a position tag. Admin only."""

    tag = await db.position_tags.find_one({"tag_id": tag_id})

    if not tag:
        raise HTTPException(
            status_code=404,
            detail="Position not found",
        )

    # Do not allow deletion while members still use this position.
    assigned_count = await db.users.count_documents({"tag": tag["value"]})

    if assigned_count > 0:
        raise HTTPException(
            status_code=400,
            detail=(
                f"This position is assigned to {assigned_count} "
                "member(s). Revoke/change their position first."
            ),
        )

    await db.position_tags.delete_one({"tag_id": tag_id})

    await notify_after_commit(
        "Position Removed",
        f"The {tag['name']} position was removed.",
        manager_audience("members"),
    )
    return {"message": "Position deleted successfully"}


@api_router.put("/admin/update-permissions")
async def update_user_permissions(
    data: UpdatePermissionsRequest,
    current_user: User = Depends(get_current_user),
):
    """Update user permissions"""
    await require_permission("members", current_user)
    # Prevent editing own permissions
    if data.user_id == current_user.user_id:
        raise HTTPException(
            status_code=400,
            detail="Cannot modify your own permissions",
        )
    user = await db.users.find_one({"user_id": data.user_id})
    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found",
        )
    await db.users.update_one(
        {"user_id": data.user_id},
        {"$set": {"permissions": data.permissions.model_dump()}},
    )
    granted_permissions = []
    if data.permissions.attendance:
        granted_permissions.append("Attendance")
    if data.permissions.members:
        granted_permissions.append("Members")
    if data.permissions.fees:
        granted_permissions.append("Fees")
    if data.permissions.inventory:
        granted_permissions.append("Inventory")
    if data.permissions.uniforms:
        granted_permissions.append("Uniforms")
    permission_text = ", ".join(granted_permissions)
    if user.get("permissions", {}) != data.permissions.model_dump():
        await notify_after_commit(
            "Permission Updated",
            f"Your current permissions: {permission_text or 'No administrative permissions'}.",
            {"user_id": data.user_id},
        )
    return {"message": "Permissions updated successfully"}


@api_router.post("/admin/assign-tag")
async def assign_tag(
    tag_data: AssignTagRequest,
    admin: User = Depends(require_admin),
):
    """Assign position tag to user. Admin only."""

    # Check member exists
    user = await db.users.find_one({"user_id": tag_data.user_id})

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found",
        )

    # Check position exists
    tag = await db.position_tags.find_one(
        {
            "value": tag_data.tag,
            "active": True,
        },
        {"_id": 0},
    )

    if not tag:
        raise HTTPException(
            status_code=404,
            detail="Position not found or inactive",
        )

    await db.users.update_one(
        {"user_id": tag_data.user_id},
        {"$set": {"tag": tag["value"]}},
    )

    notification = NotificationRecord(
        user_id=tag_data.user_id,
        title="Position Assigned",
        message=f"You have been assigned position: {tag['name']}",
    )

    if user.get("tag") != tag["value"]:
        await notify_after_commit(
            notification.title, notification.message, {"user_id": tag_data.user_id}
        )

    return {
        "message": "Position assigned successfully",
        "tag": tag,
    }


@api_router.post("/admin/assign-badge")
async def assign_badge(
    badge_data: AssignBadgeRequest, admin: User = Depends(require_admin)
):
    """Assign badge to user"""
    result = await db.users.update_one(
        {"user_id": badge_data.user_id}, {"$set": {"badge": badge_data.badge}}
    )
    if not result.matched_count:
        raise HTTPException(404, "User not found")
    notification = NotificationRecord(
        user_id=badge_data.user_id,
        title="Badge Awarded",
        message=f"You have received {badge_data.badge} badge",
    )
    if result.modified_count:
        await notify_after_commit(
            notification.title, notification.message, {"user_id": badge_data.user_id}
        )
    return {"message": "Badge assigned successfully"}


@api_router.delete("/admin/users/{user_id}/tag")
async def remove_user_tag(
    user_id: str,
    admin: User = Depends(require_admin),
):
    """Remove position from a user. Admin only."""

    user = await db.users.find_one({"user_id": user_id})

    if not user:
        raise HTTPException(
            status_code=404,
            detail="User not found",
        )

    await db.users.update_one(
        {"user_id": user_id},
        {"$set": {"tag": None}},
    )

    notification = NotificationRecord(
        user_id=user_id,
        title="Position Removed",
        message="Your band position has been removed.",
    )

    if user.get("tag") is not None:
        await notify_after_commit(
            notification.title, notification.message, {"user_id": user_id}
        )

    return {"message": "Position removed successfully"}


@api_router.delete("/admin/delete-user/{user_id}")
async def delete_user(user_id: str, admin: User = Depends(require_admin)):
    """Delete a user"""
    # Prevent self delete
    if user_id == admin.user_id:
        raise HTTPException(status_code=400, detail="Cannot delete your own account")
    member = await db.users.find_one(
        {"user_id": user_id},
        {"_id": 0, "name": 1, "its_no": 1, "role": 1},
    )
    if member and member.get("role") == "admin":
        raise HTTPException(403, "Administrator accounts cannot be deleted here")

    if member:
        await db.fees.update_many(
            {"user_id": user_id},
            {
                "$set": {
                    "historical_member_name": member.get("name"),
                    "historical_its_no": member.get("its_no"),
                }
            },
        )
    result = await db.users.delete_one({"user_id": user_id})
    if result.deleted_count == 0:
        raise HTTPException(status_code=404, detail="User not found")
    # CLEAN RELATED DATA
    await db.user_sessions.delete_many({"user_id": user_id})
    await db.attendance.delete_many({"user_id": user_id})
    # Preserve historical financial records
    # even when a member account is deleted.
    await db.member_uniforms.delete_many({"user_id": user_id})
    await notify_after_commit(
        "Member Account Removed",
        "A member account was removed.",
        manager_audience("members"),
    )
    return {"message": "User deleted successfully"}


@api_router.get("/admin/user-profile/{user_id}")
async def get_user_profile(
    user_id: str, current_user: User = Depends(get_current_user)
):
    """Get an authenticated directory profile with field-level access control."""
    is_admin = current_user.role == "admin"
    is_self = current_user.user_id == user_id
    can_view_its = is_admin or is_self or current_user.permissions.members
    can_view_fees = is_admin or is_self or current_user.permissions.fees
    # Explicit rollout switch: do not start sharing existing contact details
    # with every member until the organization has notified members/guardians.
    share_contacts = (
        os.getenv("MEMBER_DIRECTORY_SHARE_CONTACTS", "false").strip().lower() == "true"
    )
    user_doc = await db.users.find_one(
        {"user_id": user_id},
        {
            "_id": 0,
            "user_id": 1,
            "name": 1,
            "role": 1,
            "picture": 1,
            "instrument": 1,
            "joining_year": 1,
            "badge": 1,
            "tag": 1,
            "age": 1,
            "birth_date": 1,
            "its_no": 1,
            "phone": 1,
            "email_id": 1,
            "parent_contact": 1,
            "full_address": 1,
            "permissions": 1,
        },
    )
    if not user_doc:
        raise HTTPException(status_code=404, detail="User not found")
    # The organization administrator is not a directory member.
    if user_doc.get("role") == "admin" and not (is_admin or is_self):
        can_view_its = False
    can_view_contacts = (
        is_admin or is_self or (share_contacts and user_doc.get("role") == "member")
    )
    # ATTENDANCE
    practice_attendance = await db.attendance.find(
        {"user_id": user_id, "attendance_type": "practice"}, {"_id": 0}
    ).to_list(1000)
    khidmat_attendance = await db.attendance.find(
        {"user_id": user_id, "attendance_type": "khidmat"}, {"_id": 0}
    ).to_list(1000)
    duties_attendance = await db.attendance.find(
        {"user_id": user_id, "attendance_type": "duties"}, {"_id": 0}
    ).to_list(1000)
    # FEES
    fees = []

    if can_view_fees:
        fees = (
            await db.fees.find(
                {
                    "user_id": user_id,
                    "is_deleted": {"$ne": True},
                },
                {
                    "_id": 0,
                    "fee_id": 1,
                    "month": 1,
                    "amount": 1,
                    "status": 1,
                    "paid_date": 1,
                },
            )
            .sort("month", -1)
            .to_list(None)
        )
    # UNIFORMS
    uniforms = []
    # STATS
    practice_total = len(practice_attendance)
    practice_present = len([r for r in practice_attendance if r["status"] == "present"])
    practice_percentage = (
        (practice_present / practice_total * 100) if practice_total > 0 else 0
    )
    khidmat_total = len(khidmat_attendance)
    khidmat_present = len([r for r in khidmat_attendance if r["status"] == "present"])
    khidmat_percentage = (
        (khidmat_present / khidmat_total * 100) if khidmat_total > 0 else 0
    )
    duties_total = len(duties_attendance)
    duties_present = len([r for r in duties_attendance if r["status"] == "present"])
    duties_percentage = (duties_present / duties_total * 100) if duties_total > 0 else 0
    total_due = sum(f["amount"] for f in fees if f["status"] == "due")
    total_paid = sum(f["amount"] for f in fees if f["status"] == "paid")
    public_user = {
        "user_id": user_doc.get("user_id"),
        "name": user_doc.get("name"),
        "role": user_doc.get("role"),
        "picture": user_doc.get("picture"),
        "instrument": user_doc.get("instrument"),
        "joining_year": user_doc.get("joining_year"),
        "badge": user_doc.get("badge"),
        "tag": user_doc.get("tag"),
        "permissions": UserPermissions(
            **(user_doc.get("permissions") or {})
        ).model_dump(),
    }
    if can_view_its:
        public_user["its_no"] = user_doc.get("its_no")
    if can_view_contacts:
        public_user.update(
            {
                "phone": user_doc.get("phone"),
                "email_id": user_doc.get("email_id"),
                "parent_contact": user_doc.get("parent_contact"),
                "full_address": user_doc.get("full_address"),
                "age": user_doc.get("age"),
                "birth_date": user_doc.get("birth_date"),
            }
        )
    return {
        "user": public_user,
        "attendance": {
            "practice": {
                "total": practice_total,
                "present": practice_present,
                "percentage": round(practice_percentage, 2),
            },
            "khidmat": {
                "total": khidmat_total,
                "present": khidmat_present,
                "percentage": round(khidmat_percentage, 2),
            },
            "duties": {
                "total": duties_total,
                "present": duties_present,
                "percentage": round(duties_percentage, 2),
            },
        },
        "fees": (
            {
                "records": fees,
                "total_due": total_due,
                "total_paid": total_paid,
            }
            if can_view_fees
            else None
        ),
        "uniforms": uniforms,
        "can_view_private": is_admin,
        "can_view_its": can_view_its,
        "can_view_contacts": can_view_contacts,
        "can_view_fees": can_view_fees,
    }


@api_router.post("/admin/reset-password")
async def admin_reset_password(
    reset_data: ResetPasswordRequest, admin: User = Depends(require_admin)
):
    """Admin reset member password (admin only)"""
    # Validate new password
    if len(reset_data.new_password) < 6:
        raise HTTPException(
            status_code=400, detail="New password must be at least 6 characters"
        )
    # Get user
    user_doc = await db.users.find_one({"user_id": reset_data.user_id})
    if not user_doc:
        raise HTTPException(status_code=404, detail="User not found")
    # Hash and update new password
    new_password_hash = hash_password(reset_data.new_password)
    await db.users.update_one(
        {"user_id": reset_data.user_id}, {"$set": {"password_hash": new_password_hash}}
    )
    # Invalidate all sessions for this user
    await db.user_sessions.delete_many({"user_id": reset_data.user_id})
    await notify_after_commit(
        "Account Security Updated",
        "Your password was reset successfully.",
        {"user_id": reset_data.user_id},
        push=False,
    )
    return {"message": "Password reset successfully"}


# ============= STARTUP - CREATE ADMIN =============
@app.on_event("startup")
async def create_admin():
    await db.users.create_index("its_no")
    await db.users.create_index("role")
    await db.password_reset_otps.create_index("expires_at", expireAfterSeconds=0)
    await db.password_reset_limits.create_index("expires_at", expireAfterSeconds=0)
    await db.notifications.create_index("created_at", expireAfterSeconds=43200)
    await db.user_sessions.create_index("expires_at", expireAfterSeconds=0)
    await db.users.create_index("user_id", unique=True)
    await db.users.create_index("username", unique=True)
    await db.attendance.create_index([("session_id", 1)])
    await db.attendance.create_index([("attendance_type", 1), ("date", -1)])
    await db.attendance.create_index([("date", -1)])
    await db.attendance.create_index([("user_id", 1), ("date", -1)])
    await db.attendance.create_index([("user_id", 1), ("attendance_id", 1)])
    await db.fees.create_index([("user_id", 1), ("month", 1)], unique=True)
    await db.fees.create_index("fee_id", unique=True)

    await db.fees.create_index(
        [
            ("month", 1),
            ("is_deleted", 1),
        ]
    )

    await db.fees.create_index(
        [
            ("is_deleted", 1),
            ("deleted_at", -1),
        ]
    )
    await db.notifications.create_index([("user_id", 1)])
    await db.notifications.create_index([("user_id", 1), ("notification_id", 1)])
    await db.notifications.create_index([("push_status", 1), ("created_at", 1)])
    await db.notifications.create_index([("created_at", -1)])
    await db.notifications.create_index("announcement_id", sparse=True)
    await ensure_announcement_indexes(db)
    await db.achievement_bonuses.create_index(
        [("user_id", 1), ("date", -1), ("revoked", 1)]
    )
    await db.uniform_catalog.create_index("catalog_id", unique=True)
    await db.uniform_inventory.create_index("inventory_id", unique=True)
    await db.uniform_inventory.create_index(
        [
            ("catalog_id", 1),
            ("component_id", 1),
            ("size", 1),
        ],
        unique=True,
    )
    await db.member_uniforms.create_index("assignment_id", unique=True)
    await db.member_uniforms.create_index("user_id")
    await db.member_uniforms.create_index("components.inventory_id")
    await db.uniform_repairs.create_index("repair_id", unique=True)
    await db.uniform_repairs.create_index("assignment_id")
    await db.uniform_purchases.create_index("purchase_id", unique=True)
    await db.uniform_purchases.create_index("catalog_id")
    await db.about_settings.create_index("settings_id", unique=True)
    await db.about_content.create_index("content_id", unique=True)
    await db.about_content.create_index([("section_type", 1), ("display_order", 1)])
    admin_username = os.getenv("ADMIN_USERNAME", "")
    admin_password = os.getenv("ADMIN_PASSWORD", "")
    existing_admin = await db.users.find_one({"username": admin_username})
    if not existing_admin:
        admin_id = f"admin_{uuid.uuid4().hex[:12]}"
        password_hash = hash_password(admin_password)
        admin_user = {
            "user_id": admin_id,
            "its_no": admin_username,
            "username": admin_username,
            "password_hash": password_hash,
            "name": "Vajihi Admin",
            "phone": None,
            "picture": None,
            "role": "admin",
            "permissions": {
                "attendance": True,
                "inventory": True,
                "fees": True,
                "uniforms": True,
                "members": True,
            },
            "tag": None,
            "expo_push_token": None,
            "created_at": datetime.now(timezone.utc),
        }
        await db.users.insert_one(admin_user)
        logger.info(f"Admin user created: {admin_username}")
        """Create admin user if not exists"""
    if push_notifications_enabled():
        app.state.notification_worker = asyncio.create_task(notification_worker())
        app.state.app_release_worker = asyncio.create_task(
            app_release_notification_worker(db, client, queue_notifications)
        )
    if birthday_notifications_enabled():
        app.state.birthday_worker = asyncio.create_task(
            birthday_worker(db, client, queue_notifications)
        )


# Include the router in the main app
api_router.include_router(
    create_announcements_router(
        db, client, get_current_user, require_admin, queue_notifications
    )
)
api_router.include_router(create_learning_router(get_current_user))
api_router.include_router(
    create_achievement_router(
        db, client, get_current_user, require_admin, queue_notifications
    )
)
api_router.include_router(
    create_identity_router(db, get_current_user, require_permission)
)
api_router.include_router(create_notification_navigation_router(db, get_current_user))
api_router.include_router(create_app_release_router())
app.include_router(api_router)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:8081",
        "http://localhost:19006",
        "http://192.168.0.110:8081",
        "exp://192.168.0.110:8081",
        # Render backend
        "https://vajihi-scout-mumbra.onrender.com",
        # Vercel frontend
        "https://vajihi-scout-mumbra.vercel.app",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("shutdown")
async def shutdown_db_client():
    for worker_name in ("birthday_worker", "app_release_worker", "notification_worker"):
        worker = getattr(app.state, worker_name, None)
        if worker is not None:
            worker.cancel()
            try:
                await worker
            except asyncio.CancelledError:
                pass
    client.close()


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8001)
