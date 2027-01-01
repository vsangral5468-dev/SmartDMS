from sqlalchemy import create_engine, text
from app.config import settings

engine = create_engine(settings.database_url)

checks = {
    "DATABASE IDENTITY": """
        SELECT current_database(), current_user, current_schema()
    """,

    "CLASSIFICATION TABLE COUNTS": """
        SELECT 'subject_categories' AS table_name, COUNT(*) AS total
        FROM subject_categories
        UNION ALL
        SELECT 'subject_subcategories', COUNT(*) FROM subject_subcategories
        UNION ALL
        SELECT 'document_categories', COUNT(*) FROM document_categories
        UNION ALL
        SELECT 'document_subcategories', COUNT(*) FROM document_subcategories
        UNION ALL
        SELECT 'office_files', COUNT(*) FROM office_files
        UNION ALL
        SELECT 'document_receipts', COUNT(*) FROM document_receipts
        UNION ALL
        SELECT 'document_assets', COUNT(*) FROM document_assets
        UNION ALL
        SELECT 'central_documents', COUNT(*) FROM central_documents
        UNION ALL
        SELECT 'standalone_documents', COUNT(*) FROM standalone_documents
        ORDER BY table_name
    """,

    "CLASSIFICATION FOREIGN KEYS": """
        SELECT
            tc.table_name,
            kcu.column_name,
            ccu.table_name AS referenced_table,
            ccu.column_name AS referenced_column,
            tc.constraint_name
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu
          ON tc.constraint_name = kcu.constraint_name
         AND tc.constraint_schema = kcu.constraint_schema
        JOIN information_schema.constraint_column_usage ccu
          ON ccu.constraint_name = tc.constraint_name
         AND ccu.constraint_schema = tc.constraint_schema
        WHERE tc.constraint_type = 'FOREIGN KEY'
          AND tc.table_schema = 'public'
          AND (
            tc.table_name IN (
              'subject_categories', 'subject_subcategories',
              'document_categories', 'document_subcategories',
              'office_files', 'document_receipts',
              'document_assets', 'central_documents',
              'standalone_documents'
            )
            OR ccu.table_name IN (
              'subject_categories', 'subject_subcategories',
              'document_categories', 'document_subcategories'
            )
          )
        ORDER BY tc.table_name, kcu.column_name
    """,

    "UNIQUE AND CHECK CONSTRAINTS": """
        SELECT
            tc.table_name,
            tc.constraint_name,
            tc.constraint_type
        FROM information_schema.table_constraints tc
        WHERE tc.table_schema = 'public'
          AND tc.table_name IN (
            'subject_categories', 'subject_subcategories',
            'document_categories', 'document_subcategories',
            'office_files', 'document_receipts',
            'document_assets', 'central_documents',
            'standalone_documents'
          )
          AND tc.constraint_type IN ('UNIQUE', 'CHECK', 'PRIMARY KEY')
        ORDER BY tc.table_name, tc.constraint_type
    """,

    "ORPHAN SUBJECT SUBCATEGORIES": """
        SELECT COUNT(*) AS orphan_count
        FROM subject_subcategories s
        LEFT JOIN subject_categories c ON c.id = s.category_id
        WHERE c.id IS NULL
    """,

    "INVALID RECEIPT CATEGORIES": """
        SELECT COUNT(*) AS invalid_count
        FROM document_receipts r
        LEFT JOIN subject_categories c ON c.id = r.category_id
        WHERE r.category_id IS NOT NULL AND c.id IS NULL
    """,

    "INVALID RECEIPT SUBCATEGORIES": """
        SELECT COUNT(*) AS invalid_count
        FROM document_receipts r
        LEFT JOIN subject_subcategories s ON s.id = r.subcategory_id
        WHERE r.subcategory_id IS NOT NULL AND s.id IS NULL
    """,

    "INVALID OFFICE FILE CATEGORIES": """
        SELECT COUNT(*) AS invalid_count
        FROM office_files o
        LEFT JOIN subject_categories c ON c.id = o.subject_category_id
        WHERE o.subject_category_id IS NOT NULL AND c.id IS NULL
    """,

    "OFFICE FILE SUBCATEGORY MATCHING": """
        SELECT
            COUNT(*) FILTER (WHERE o.subcategory_id IS NOT NULL) AS populated,
            COUNT(*) FILTER (
                WHERE o.subcategory_id IS NOT NULL AND s.id IS NOT NULL
            ) AS matching_subject_subcategory,
            COUNT(*) FILTER (
                WHERE o.subcategory_id IS NOT NULL AND s.id IS NULL
            ) AS unmatched_subject_subcategory
        FROM office_files o
        LEFT JOIN subject_subcategories s
          ON s.id = o.subcategory_id::text
    """,

    "ASSET SUBJECT CATEGORY MATCHING": """
        SELECT
            COUNT(*) FILTER (WHERE a.category_id IS NOT NULL) AS populated,
            COUNT(*) FILTER (
                WHERE a.category_id IS NOT NULL AND c.id IS NOT NULL
            ) AS matching_subject_category,
            COUNT(*) FILTER (
                WHERE a.category_id IS NOT NULL AND c.id IS NULL
            ) AS unmatched_subject_category
        FROM document_assets a
        LEFT JOIN subject_categories c ON c.id = a.category_id
    """,

    "ASSET SUBJECT SUBCATEGORY MATCHING": """
        SELECT
            COUNT(*) FILTER (WHERE a.subcategory_id IS NOT NULL) AS populated,
            COUNT(*) FILTER (
                WHERE a.subcategory_id IS NOT NULL AND s.id IS NOT NULL
            ) AS matching_subject_subcategory,
            COUNT(*) FILTER (
                WHERE a.subcategory_id IS NOT NULL AND s.id IS NULL
            ) AS unmatched_subject_subcategory
        FROM document_assets a
        LEFT JOIN subject_subcategories s ON s.id = a.subcategory_id
    """,

    "CENTRAL DOCUMENT LEGACY UUID USAGE": """
        SELECT
            COUNT(*) AS total_records,
            COUNT(category_id) AS with_legacy_category,
            COUNT(subcategory_id) AS with_legacy_subcategory,
            COUNT(*) FILTER (
                WHERE category_id IS NOT NULL AND subcategory_id IS NOT NULL
            ) AS with_both
        FROM central_documents
    """,

    "CENTRAL DOCUMENT CATEGORY DISTRIBUTION": """
        SELECT category_id, COUNT(*) AS total
        FROM central_documents
        WHERE category_id IS NOT NULL
        GROUP BY category_id
        ORDER BY total DESC
        LIMIT 30
    """,

    "CENTRAL DOCUMENT SUBCATEGORY DISTRIBUTION": """
        SELECT subcategory_id, COUNT(*) AS total
        FROM central_documents
        WHERE subcategory_id IS NOT NULL
        GROUP BY subcategory_id
        ORDER BY total DESC
        LIMIT 30
    """,

    "ASSET CLASSIFICATION SAMPLE": """
        SELECT id, office_file_id, category_id, subcategory_id, section_id
        FROM document_assets
        WHERE category_id IS NOT NULL OR subcategory_id IS NOT NULL
        LIMIT 30
    """,

    "OFFICE FILE CLASSIFICATION SAMPLE": """
        SELECT id, section_id, subject_category_id, subcategory_id
        FROM office_files
        WHERE subject_category_id IS NOT NULL OR subcategory_id IS NOT NULL
        LIMIT 30
    """
}

with engine.connect() as conn:
    identity = conn.execute(text(checks["DATABASE IDENTITY"])).one()
    print("\nDATABASE:", identity)

    if identity != ("smartdms_test_clean", "smartdms_app", "public"):
        raise SystemExit("STOP: Unexpected database identity.")

    for title, sql in checks.items():
        if title == "DATABASE IDENTITY":
            continue

        print("\n" + "=" * 85)
        print(title)
        print("=" * 85)

        try:
            result = conn.execute(text(sql))
            print(" | ".join(result.keys()))
            for row in result.fetchall():
                print(" | ".join(str(value) for value in row))
        except Exception as exc:
            print("QUERY ERROR:", repr(exc))

engine.dispose()
