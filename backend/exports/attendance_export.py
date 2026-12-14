from datetime import date
from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter


def generate_attendance_excel(records, filename):
    wb = Workbook()
    ws = wb.active
    ws.title = "Attendance"
    ws.append(
        ["Date", "Attendance Type", "Event", "Member Name", "ITS Number", "Status"]
    )
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="392477")
        cell.alignment = Alignment(vertical="center")
    ws.row_dimensions[1].height = 26
    for index, record in enumerate(records, 2):
        raw_date = str(record.get("date") or "")
        try:
            value = date.fromisoformat(raw_date)
        except ValueError:
            value = raw_date
        values = [
            value,
            record.get("attendance_type"),
            record.get("event_name"),
            record.get("name"),
            record.get("its_no"),
            record.get("status"),
        ]
        for col, value in enumerate(values, 1):
            cell = ws.cell(index, col)
            if isinstance(value, date):
                cell.value = value
                cell.number_format = "dd-mm-yyyy"
            else:
                cell.value = "" if value is None else str(value)
                cell.data_type = (
                    "s"  # Never interpret member-supplied text as formulas.
                )
            cell.alignment = Alignment(vertical="top", wrap_text=col in (3, 4))
            if index % 2 == 0:
                cell.fill = PatternFill("solid", fgColor="F4F1FA")
        ws.cell(index, 5).number_format = "@"
        status = ws.cell(index, 6)
        if status.value.lower() in ("present", "absent"):
            present = status.value.lower() == "present"
            status.fill = PatternFill(
                "solid", fgColor="DCFCE7" if present else "FEE2E2"
            )
            status.font = Font(bold=True, color="166534" if present else "991B1B")
    for col, width in enumerate((16, 22, 36, 36, 18, 15), 1):
        ws.column_dimensions[get_column_letter(col)].width = width
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions
    wb.save(filename)
    return filename
