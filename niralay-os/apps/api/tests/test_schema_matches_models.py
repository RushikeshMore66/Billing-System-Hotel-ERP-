"""The migrated PostgreSQL schema must have the column types the models declare."""

from __future__ import annotations

import pytest
from sqlalchemy import inspect

import app.models  # noqa: F401  (register all models on Base)
from app.database.base import Base
from tests.conftest import _test_engine


@pytest.mark.skipif(
    _test_engine.dialect.name != "postgresql",
    reason="needs TEST_DATABASE_URL pointing at PostgreSQL",
)
def test_column_types_match_models() -> None:
    inspector = inspect(_test_engine)
    dialect = _test_engine.dialect
    mismatches = []
    for table in Base.metadata.sorted_tables:
        db_columns = {c["name"]: c for c in inspector.get_columns(table.name)}
        for column in table.columns:
            if column.name not in db_columns:
                mismatches.append(f"{table.name}.{column.name}: missing in database")
                continue
            model_type = column.type.compile(dialect=dialect)
            db_type = db_columns[column.name]["type"].compile(dialect=dialect)
            if model_type != db_type:
                mismatches.append(f"{table.name}.{column.name}: model {model_type}, database {db_type}")
    assert mismatches == []
