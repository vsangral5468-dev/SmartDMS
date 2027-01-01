from pathlib import Path
from sqlalchemy import create_engine, text
from app.config import settings

engine = create_engine(settings.database_url)

files = [
    "phase1_columns.sql",
    "phase1_foreign_keys.sql",
    "phase1_counts.sql",
    "phase1_orphans.sql",
    "phase1_legacy_usage.sql",
]

with engine.connect() as conn:
    identity = conn.execute(text(
        "SELECT current_database(), current_user, current_schema()"
    )).one()

    print("\nDATABASE IDENTITY:", identity)

    if identity != ("smartdms_test_clean", "smartdms_app", "public"):
        raise SystemExit("STOPPED: Database identity does not match expected target.")

    for filename in files:
        path = Path(filename)

        print("\n" + "=" * 75)
        print("RUNNING:", filename)
        print("=" * 75)

        if not path.exists():
            print("FILE NOT FOUND:", filename)
            continue

        sql = path.read_text(encoding="utf-8-sig")

        # These audit files contain read-only SELECT statements.
        for statement in sql.split(";"):
            statement = statement.strip()
            if not statement:
                continue

            result = conn.execute(text(statement))
            if result.returns_rows:
                rows = result.fetchall()
                print("COLUMNS:", result.keys())
                for row in rows:
                    print(row)

engine.dispose()
