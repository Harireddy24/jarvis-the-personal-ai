"""Data Analyst Agent utilities: CSV and Excel parsing, cleaning, stats, charts, and reports."""

import csv
import io
import statistics
from pathlib import Path
from typing import Any, Dict, List

from fastapi import HTTPException, UploadFile, status
from openpyxl import load_workbook
from sqlalchemy.orm import Session

from app.models import DataDataset, User
from app.services.ai_service import generate_chat_completion
from app.utils.logger import get_logger

logger = get_logger(__name__)

MAX_DATASET_BYTES = 10 * 1024 * 1024  # 10 MB


def _clean_cell(val: Any) -> Any:
    if val is None:
        return None
    if isinstance(val, str):
        stripped = val.strip()
        return stripped if stripped != "" else None
    return val


def _parse_numeric(val: Any) -> float | None:
    if val is None or isinstance(val, bool):
        return None
    if isinstance(val, (int, float)):
        return float(val)
    if isinstance(val, str):
        cleaned = val.replace(",", "").replace("$", "").replace("%", "").strip()
        try:
            return float(cleaned)
        except ValueError:
            return None
    return None


def _read_csv_rows(raw_bytes: bytes) -> List[List[Any]]:
    try:
        text = raw_bytes.decode("utf-8-sig")
    except UnicodeDecodeError:
        text = raw_bytes.decode("latin-1")
    reader = csv.reader(io.StringIO(text))
    return [row for row in reader if any(str(cell).strip() for cell in row)]


def _read_excel_rows(raw_bytes: bytes) -> List[List[Any]]:
    wb = load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
    sheet = wb.active
    rows = []
    for row in sheet.iter_rows(values_only=True):
        if any(cell is not None and str(cell).strip() != "" for cell in row):
            rows.append(list(row))
    wb.close()
    return rows


async def process_dataset_upload(
    db: Session, user: User, upload_file: UploadFile
) -> DataDataset:
    """Validate, clean, statistically summarize, and build chart data from CSV or Excel."""
    filename = Path(upload_file.filename or "dataset.csv").name
    lower_name = filename.lower()

    if not (lower_name.endswith(".csv") or lower_name.endswith(".xlsx")):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only .csv and .xlsx Excel files are supported.",
        )

    raw_bytes = await upload_file.read()
    if not raw_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded dataset file is empty.",
        )
    if len(raw_bytes) > MAX_DATASET_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Dataset exceeds maximum allowed size of 10 MB.",
        )

    try:
        raw_rows = (
            _read_csv_rows(raw_bytes)
            if lower_name.endswith(".csv")
            else _read_excel_rows(raw_bytes)
        )
    except Exception as exc:
        logger.error("Dataset parse failed for %s: %s", filename, exc)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Failed to parse spreadsheet: {str(exc)}",
        ) from exc

    if len(raw_rows) < 2:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Dataset must contain a header row and at least one data row.",
        )

    raw_headers = raw_rows[0]
    columns: List[str] = [
        (str(h).strip() if h is not None and str(h).strip() else f"column_{idx + 1}")
        for idx, h in enumerate(raw_headers)
    ]

    cleaned_rows: List[Dict[str, Any]] = []
    seen_rows = set()
    duplicates_removed = 0

    for raw_row in raw_rows[1:]:
        row_dict: Dict[str, Any] = {}
        for idx, col_name in enumerate(columns):
            val = raw_row[idx] if idx < len(raw_row) else None
            row_dict[col_name] = _clean_cell(val)

        if all(v is None for v in row_dict.values()):
            continue

        row_sig = tuple((k, str(row_dict[k])) for k in columns)
        if row_sig in seen_rows:
            duplicates_removed += 1
            continue
        seen_rows.add(row_sig)
        cleaned_rows.append(row_dict)

    if not cleaned_rows:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Dataset contains no valid rows after cleaning.",
        )

    # Compute column-level statistics
    column_stats: Dict[str, Any] = {}
    numeric_columns: List[str] = []
    categorical_columns: List[str] = []

    for col in columns:
        values = [r[col] for r in cleaned_rows]
        non_null = [v for v in values if v is not None]
        null_count = len(values) - len(non_null)
        nums = [n for v in non_null if (n := _parse_numeric(v)) is not None]

        if nums and len(nums) >= max(1, len(non_null) // 2):
            numeric_columns.append(col)
            column_stats[col] = {
                "type": "numeric",
                "non_null": len(non_null),
                "nulls": null_count,
                "min": round(min(nums), 4),
                "max": round(max(nums), 4),
                "mean": round(statistics.mean(nums), 4),
                "median": round(statistics.median(nums), 4),
                "sum": round(sum(nums), 4),
            }
        else:
            categorical_columns.append(col)
            freq: Dict[str, int] = {}
            for v in non_null:
                key = str(v)
                freq[key] = freq.get(key, 0) + 1
            top_items = sorted(freq.items(), key=lambda x: x[1], reverse=True)[:5]
            column_stats[col] = {
                "type": "categorical",
                "non_null": len(non_null),
                "nulls": null_count,
                "unique": len(freq),
                "top_values": [{"label": k, "count": cnt} for k, cnt in top_items],
            }

    # Build chart data (first categorical + first numeric, or first numeric across rows)
    chart_data: List[Dict[str, Any]] = []
    if numeric_columns:
        metric_col = numeric_columns[0]
        label_col = categorical_columns[0] if categorical_columns else None
        if label_col:
            grouped: Dict[str, float] = {}
            for row in cleaned_rows:
                lbl = str(row.get(label_col) or "Unknown")
                num = _parse_numeric(row.get(metric_col))
                if num is not None:
                    grouped[lbl] = grouped.get(lbl, 0.0) + num
            chart_data = [
                {"label": k[:24], "value": round(v, 2), "metric": metric_col}
                for k, v in sorted(grouped.items(), key=lambda x: x[1], reverse=True)[:12]
            ]
        else:
            chart_data = [
                {
                    "label": f"Row {idx + 1}",
                    "value": round(_parse_numeric(row.get(metric_col)) or 0.0, 2),
                    "metric": metric_col,
                }
                for idx, row in enumerate(cleaned_rows[:12])
            ]
    elif categorical_columns:
        cat_col = categorical_columns[0]
        chart_data = [
            {"label": item["label"][:24], "value": item["count"], "metric": "count"}
            for item in column_stats[cat_col].get("top_values", [])
        ]

    summary_stats = {
        "total_rows": len(cleaned_rows),
        "duplicates_removed": duplicates_removed,
        "column_count": len(columns),
        "numeric_columns": numeric_columns,
        "categorical_columns": categorical_columns,
        "columns": column_stats,
    }

    # Generate analytical narrative (gracefully fallback to statistical report if AI key missing)
    report_lines = [
        f"# Data Analysis Report: {filename}",
        "",
        f"- **Cleaned Rows:** {len(cleaned_rows)} (duplicates removed: {duplicates_removed})",
        f"- **Columns ({len(columns)}):** {', '.join(columns)}",
        "",
        "## Column Metrics",
    ]
    for col, st in column_stats.items():
        if st["type"] == "numeric":
            report_lines.append(
                f"- **{col}** (numeric): min={st['min']}, max={st['max']}, mean={st['mean']}, median={st['median']}, nulls={st['nulls']}"
            )
        else:
            top_str = ", ".join(f"{t['label']} ({t['count']})" for t in st["top_values"][:3])
            report_lines.append(
                f"- **{col}** (categorical): unique={st['unique']}, nulls={st['nulls']}, top=[{top_str}]"
            )

    try:
        ai_insights = generate_chat_completion(
            messages=[
                {
                    "role": "system",
                    "content": (
                        "You are ZETESIS AI Data Analyst Agent. Given verified summary statistics from a "
                        "cleaned CSV/Excel dataset, write 3-5 concise executive insights and anomalies. "
                        "Use only the provided numbers."
                    ),
                },
                {
                    "role": "user",
                    "content": "\n".join(report_lines),
                },
            ],
            temperature=0.25,
            max_tokens=500,
        )
        report_lines.extend(["", "## AI Analytical Insights", ai_insights])
    except HTTPException:
        report_lines.extend(
            [
                "",
                "## Summary Notes",
                "Statistical profile computed directly from cleaned dataset rows.",
            ]
        )

    dataset = DataDataset(
        user_id=user.id,
        filename=filename[:255],
        row_count=len(cleaned_rows),
        columns_json=columns,
        summary_stats_json=summary_stats,
        chart_data_json=chart_data,
        cleaned_preview_json=cleaned_rows[:20],
        report_text="\n".join(report_lines),
    )
    db.add(dataset)
    db.commit()
    db.refresh(dataset)
    logger.info("Analyzed dataset id=%s (%s rows) for user=%s", dataset.id, dataset.row_count, user.id)
    return dataset


def list_datasets(db: Session, user_id: int) -> List[DataDataset]:
    return (
        db.query(DataDataset)
        .filter(DataDataset.user_id == user_id)
        .order_by(DataDataset.created_at.desc())
        .all()
    )


def get_user_dataset(db: Session, user_id: int, dataset_id: int) -> DataDataset:
    ds = (
        db.query(DataDataset)
        .filter(DataDataset.id == dataset_id, DataDataset.user_id == user_id)
        .first()
    )
    if not ds:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Dataset not found.",
        )
    return ds
