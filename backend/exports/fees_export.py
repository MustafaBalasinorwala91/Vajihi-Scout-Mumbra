from io import BytesIO
from datetime import date, datetime, timezone, timedelta
from decimal import Decimal
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
import json

from openpyxl import Workbook
from openpyxl.styles import (
    Font,
    PatternFill,
    Alignment,
    Border,
    Side,
)
from openpyxl.utils import get_column_letter

MONTHS = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
]

HEADER_FILL = "17365D"
GREEN_FILL = "DCFCE7"
RED_FILL = "FEE2E2"
YELLOW_FILL = "FEF3C7"
GRAY_FILL = "E5E7EB"

CURRENCY_FORMAT = '"₹"#,##0.00'

IST = timezone(timedelta(hours=5, minutes=30))


def safe_text(value):
    """Prevent spreadsheet formula injection."""

    if value is None:
        return ""

    value = ILLEGAL_CHARACTERS_RE.sub("", str(value))

    if value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value

    return value


def format_datetime(value):
    if not value:
        return ""

    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.replace("Z", "+00:00"))
        except ValueError:
            return safe_text(value)

    if isinstance(value, datetime):

        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)

        return value.astimezone(IST).strftime("%d-%m-%Y %I:%M:%S %p")

    return safe_text(value)


def payment_date(value):
    if isinstance(value, str):
        try:
            return date.fromisoformat(value)
        except ValueError:
            pass
    return value or ""


def money_sum(values):
    return float(round(sum((Decimal(str(v)) for v in values), Decimal(0)), 2))


def append_safe_row(sheet, values):
    sheet.append(
        [safe_text(value) if isinstance(value, str) else value for value in values]
    )


def style_sheet(sheet, widths, freeze="A2"):
    sheet.freeze_panes = freeze
    sheet.sheet_view.showGridLines = False

    for cell in sheet[1]:
        cell.fill = PatternFill(
            "solid",
            fgColor=HEADER_FILL,
        )
        cell.font = Font(
            bold=True,
            color="FFFFFF",
        )
        cell.alignment = Alignment(
            horizontal="center",
            vertical="center",
            wrap_text=True,
        )

    sheet.row_dimensions[1].height = 30

    for index, width in enumerate(widths, start=1):
        sheet.column_dimensions[get_column_letter(index)].width = width

    for row in sheet.iter_rows(min_row=2):
        for cell in row:
            cell.alignment = Alignment(
                vertical="center",
                wrap_text=True,
            )
            cell.border = Border(
                bottom=Side(
                    style="hair",
                    color="D1D5DB",
                )
            )

    sheet.auto_filter.ref = sheet.dimensions


def color_status(cell, status):
    colors = {
        "paid": GREEN_FILL,
        "due": RED_FILL,
        "deleted": YELLOW_FILL,
        "not_applicable": GRAY_FILL,
    }

    cell.fill = PatternFill(
        "solid",
        fgColor=colors.get(status, "FFFFFF"),
    )


def generate_fees_excel(
    year,
    members,
    raw_records,
    exported_by,
):
    members = list(members)
    raw_records = list(raw_records)
    expected_months = [f"{year:04d}-{m:02d}" for m in range(1, 13)]
    for member in members:
        months = [r["month"] for r in member["fees"]]
        if sorted(months) != expected_months:
            raise ValueError("Invalid annual fee month coverage; export stopped")
    workbook = Workbook()

    summary_sheet = workbook.active
    summary_sheet.title = "Annual Summary"

    monthly_sheet = workbook.create_sheet("Monthly Records")

    payments_sheet = workbook.create_sheet("Payments")

    audit_sheet = workbook.create_sheet("Audit History")

    generated_at = datetime.now(IST)

    total_paid = money_sum(member["summary"]["total_paid"] for member in members)

    total_pending = money_sum(member["summary"]["total_pending"] for member in members)

    total_outstanding = money_sum(
        member["summary"]["total_outstanding"] for member in members
    )

    total_amount = round(total_paid + total_pending, 2)

    active_count = sum(not member["is_former_member"] for member in members)

    historical_count = len(members) - active_count

    deleted_count = sum(member["summary"]["deleted_months"] for member in members)

    projected_count = sum(
        record["status"] == "due" and not record.get("generated", False)
        for member in members
        for record in member["fees"]
    )

    collection_percentage = total_paid / total_amount if total_amount else 0

    # =========================================
    # SHEET 1: ANNUAL SUMMARY
    # =========================================

    summary_sheet.append(["Description", "Value"])

    summary_rows = [
        ("Organization", "Vajihi Scout Mumbra"),
        ("Report Year", year),
        ("Generated At (IST)", format_datetime(generated_at)),
        ("Exported By", exported_by),
        ("Active Members", active_count),
        ("Former / Inactive Members", historical_count),
        ("Total Members Included", len(members)),
        ("Total Annual Fees", total_amount),
        ("Total Collected", total_paid),
        ("Total Pending", total_pending),
        ("Outstanding Through Current Month", total_outstanding),
        ("Collection Percentage", collection_percentage),
        ("Deleted Records", deleted_count),
        ("Projected Pending Months", projected_count),
        ("Report Basis", "Fee year, not cash receipt year"),
        ("Projected Records", "Calculated fees not yet generated in database"),
        ("Deleted Records Policy", "Excluded from totals; retained in audit history"),
        ("Payments Sheet", "Currently verified, non-deleted payments only"),
    ]

    for description, value in summary_rows:

        append_safe_row(
            summary_sheet,
            [description, value],
        )

        row_number = summary_sheet.max_row

        if description in [
            "Total Annual Fees",
            "Total Collected",
            "Total Pending",
            "Outstanding Through Current Month",
        ]:
            summary_sheet.cell(
                row=row_number,
                column=2,
            ).number_format = CURRENCY_FORMAT

        if description == "Collection Percentage":
            summary_sheet.cell(
                row=row_number,
                column=2,
            ).number_format = "0.00%"

    style_sheet(summary_sheet, [42, 70])

    summary_sheet.auto_filter.ref = None

    # =========================================
    # SHEET 2: MONTHLY RECORDS
    # =========================================

    monthly_sheet.append(
        [
            "Sr. No.",
            "Member Name",
            "ITS Number",
            "Membership",
            *MONTHS,
            "Annual Total",
            "Paid Amount",
            "Pending Amount",
            "Outstanding Amount",
            "Paid Months",
            "Pending Months",
            "Deleted Months",
            "User ID",
        ]
    )

    member_lookup = {}

    for index, member in enumerate(members, start=1):

        member_lookup[member["user_id"]] = member

        monthly_values = []

        ordered_fees = sorted(member["fees"], key=lambda r: r["month"])
        for record in ordered_fees:

            status = record["status"]
            amount = record.get("amount") or 0

            if status == "paid":
                display = f"Paid\n₹{amount:,.2f}"

            elif status == "due":

                label = "Pending" if record.get("generated") else "Pending (Projected)"

                display = f"{label}\n₹{amount:,.2f}"

            elif status == "deleted":
                display = "Deleted"

            else:
                display = "N/A"

            monthly_values.append(display)

        summary = member["summary"]

        append_safe_row(
            monthly_sheet,
            [
                index,
                member["name"],
                str(member.get("its_no") or ""),
                ("Former / Inactive" if member["is_former_member"] else "Active"),
                *monthly_values,
                summary["total_amount"],
                summary["total_paid"],
                summary["total_pending"],
                summary["total_outstanding"],
                summary["paid_months"],
                summary["pending_months"],
                summary["deleted_months"],
                member["user_id"],
            ],
        )

        row_number = monthly_sheet.max_row

        monthly_sheet.row_dimensions[row_number].height = 45

        for month_index, record in enumerate(
            ordered_fees,
            start=5,
        ):
            color_status(
                monthly_sheet.cell(
                    row=row_number,
                    column=month_index,
                ),
                record["status"],
            )

        for column in range(17, 21):
            monthly_sheet.cell(
                row=row_number,
                column=column,
            ).number_format = CURRENCY_FORMAT

    style_sheet(
        monthly_sheet,
        [10, 28, 18, 22] + [23] * 12 + [20] * 7 + [28],
        freeze="E2",
    )

    # =========================================
    # SHEET 3: VERIFIED PAYMENTS
    # =========================================

    payments_sheet.append(
        [
            "Sr. No.",
            "Member Name",
            "ITS Number",
            "Fee Month",
            "Amount",
            "Payment Date",
            "Verified By",
            "Verified At (IST)",
            "Fee ID",
            "Verifier ID",
            "User ID",
        ]
    )

    payment_index = 0

    for record in sorted(
        raw_records, key=lambda r: (r["month"], r["user_id"], r["fee_id"])
    ):

        if record.get("is_deleted", False):
            continue

        if record.get("status") != "paid":
            continue

        payment_index += 1

        member = member_lookup.get(record["user_id"], {})

        append_safe_row(
            payments_sheet,
            [
                payment_index,
                member.get("name", "Unknown"),
                str(member.get("its_no") or ""),
                record["month"],
                record["amount"],
                payment_date(record.get("paid_date")),
                record.get("verified_by_name") or "",
                format_datetime(record.get("verified_at")),
                record["fee_id"],
                record.get("verified_by") or "",
                record["user_id"],
            ],
        )

        payments_sheet.cell(
            row=payments_sheet.max_row,
            column=5,
        ).number_format = CURRENCY_FORMAT

        payments_sheet.cell(row=payments_sheet.max_row, column=6).number_format = (
            "dd-mm-yyyy"
        )

    style_sheet(
        payments_sheet,
        [10, 28, 18, 15, 18, 18, 28, 28, 28, 28, 28],
    )

    # =========================================
    # SHEET 4: AUDIT HISTORY
    # =========================================

    audit_sheet.append(
        [
            "Sr. No.",
            "Member Name",
            "ITS Number",
            "Fee Month",
            "Action",
            "Reason",
            "Performed By",
            "Performed At (IST)",
            "Previous Values",
            "Updated Values",
            "Fee ID",
            "Audit ID",
            "User ID",
            "Performed By ID",
        ]
    )

    audit_index = 0

    for record in sorted(
        raw_records, key=lambda r: (r["month"], r["user_id"], r["fee_id"])
    ):

        member = member_lookup.get(record["user_id"], {})

        for audit in record.get("audit_history", []):

            audit_index += 1

            append_safe_row(
                audit_sheet,
                [
                    audit_index,
                    member.get("name", "Unknown"),
                    str(member.get("its_no") or ""),
                    record["month"],
                    audit.get("action") or "",
                    audit.get("reason") or "",
                    audit.get("performed_by_name") or "",
                    format_datetime(audit.get("performed_at")),
                    json.dumps(
                        audit.get("before", {}),
                        default=str,
                        ensure_ascii=False,
                    ),
                    json.dumps(
                        audit.get("after", {}),
                        default=str,
                        ensure_ascii=False,
                    ),
                    record["fee_id"],
                    audit.get("audit_id") or "",
                    record["user_id"],
                    audit.get("performed_by") or "",
                ],
            )

            audit_sheet.row_dimensions[audit_sheet.max_row].height = 65

    style_sheet(
        audit_sheet,
        [
            10,
            28,
            18,
            15,
            22,
            50,
            28,
            28,
            65,
            65,
            28,
            42,
            28,
            28,
        ],
    )

    # Generate workbook in memory.
    output = BytesIO()

    workbook.save(output)
    workbook.close()

    output.seek(0)

    return output
