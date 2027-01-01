
"""OpenSearch-powered document search API for SmartDMS."""

from __future__ import annotations

import logging
from typing import Annotated, Any

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.auth import get_current_user, get_db
from app.services.opensearch_service import health_check, search_documents

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/search", tags=["Search"])


# ---------------------------------------------------------------------------
# Authorization
# ---------------------------------------------------------------------------

def _require_admin_search(db: Session, user: Any) -> None:
    """Allow global document Search only to active administrators."""

    is_admin = db.execute(
        text("""
            SELECT
                EXISTS (
                    SELECT 1
                    FROM public.users u
                    WHERE u.id::text = :uid
                      AND u.is_active = TRUE
                      AND lower(u.role) IN (
                          'admin',
                          'system_admin',
                          'super_admin'
                      )
                )
                OR EXISTS (
                    SELECT 1
                    FROM public.user_roles ur
                    JOIN public.app_roles r
                      ON r.id = ur.role_id
                     AND r.is_active = TRUE
                    WHERE ur.user_id::text = :uid
                      AND upper(r.role_code) IN (
                          'ADMIN',
                          'SYSTEM_ADMIN',
                          'SUPER_ADMIN'
                      )
                )
        """),
        {"uid": str(user.id)},
    ).scalar_one()

    if not is_admin:
        raise HTTPException(
            status_code=403,
            detail="Global document search is available to administrators only.",
        )


# ---------------------------------------------------------------------------
# Pertains To identity lookup
# ---------------------------------------------------------------------------

@router.get("/identities")
def search_identities(
    user: Annotated[Any, Depends(get_current_user)],
    q: str = Query("", max_length=150),
    identity_type: str = Query(
        "ALL",
        pattern="^(ALL|CONTACT|UNIT)$",
    ),
    limit: int = Query(20, ge=1, le=50),
    db: Session = Depends(get_db),
):
    """
    Administrator-only identity lookup for the Pertains To filter.

    CONTACT returns active contacts.
    UNIT returns active SECTION organizational units.

    Each result contains its stable database ID and identity type.
    """

    _require_admin_search(db, user)

    search_text = q.strip()

    if len(search_text) < 2:
        return {"items": [], "count": 0}

    rows = db.execute(
        text("""
            SELECT *
            FROM (
                SELECT
                    c.id::text AS id,
                    'CONTACT'::text AS identity_type,
                    upper(COALESCE(c.identity_scope, 'EXTERNAL'))
                        AS identity_scope,
                    c.contact_name AS name,
                    COALESCE(
                        r.rank_name,
                        c.designation,
                        c.contact_rank
                    ) AS designation,
                    COALESCE(
                        o.organization_name,
                        c.organization_name,
                        c.organization,
                        ou.unit_name
                    ) AS organization_name,
                    ou.unit_name AS unit_name

                FROM public.contacts c

                LEFT JOIN public.organizations o
                    ON o.id::text = c.organization_id::text

                LEFT JOIN public.ranks r
                    ON r.id::text = c.rank_id::text

                LEFT JOIN public.organization_units ou
                    ON ou.id::text = c.organization_unit_id

                WHERE c.is_active = TRUE
                  AND :identity_type IN ('ALL', 'CONTACT')
                  AND (
                      c.contact_name ILIKE :pattern
                      OR COALESCE(o.organization_name, '') ILIKE :pattern
                      OR COALESCE(c.organization_name, '') ILIKE :pattern
                      OR COALESCE(c.organization, '') ILIKE :pattern
                      OR COALESCE(ou.unit_name, '') ILIKE :pattern
                  )

                UNION ALL

                SELECT
                    ou.id::text AS id,
                    'UNIT'::text AS identity_type,
                    'INTERNAL'::text AS identity_scope,
                    ou.unit_name AS name,
                    NULL::text AS designation,
                    NULL::text AS organization_name,
                    ou.unit_name AS unit_name

                FROM public.organization_units ou

                WHERE ou.is_active = TRUE
                  AND upper(ou.unit_type) = 'SECTION'
                  AND :identity_type IN ('ALL', 'UNIT')
                  AND (
                      ou.unit_name ILIKE :pattern
                      OR COALESCE(ou.unit_code, '') ILIKE :pattern
                  )
            ) identities

            ORDER BY
                CASE
                    WHEN lower(name) = lower(:q) THEN 0
                    ELSE 1
                END,
                name

            LIMIT :limit
        """),
        {
            "q": search_text,
            "pattern": f"%{search_text}%",
            "identity_type": identity_type,
            "limit": limit,
        },
    ).mappings().all()

    return {
        "items": [dict(row) for row in rows],
        "count": len(rows),
    }


# ---------------------------------------------------------------------------
# Shared document search implementation
# ---------------------------------------------------------------------------

def _perform_search(
    *,
    user: Any,
    query: str,
    limit: int,
    section_id: str | None,
    category_id: str | None,
    subcategory_id: str | None,
    document_type: str | None,
    context_type: str | None,
    mime_type: str | None,
    retention_type: str | None,
    pertains_to_type: str | None,
    pertains_to_name: str | None,
    pertains_to_identity_type: str | None,
    pertains_to_identity_id: str | None,
    office_file_id: str | None,
    mode: str,
    db: Session,
) -> dict:
    """Execute an administrator-authorized document search."""

    # Authorization must happen before OpenSearch is accessed.
    _require_admin_search(db, user)

    identity_type = (pertains_to_identity_type or "").strip().upper()
    identity_id = (pertains_to_identity_id or "").strip()
    if bool(identity_type) != bool(identity_id):
        raise HTTPException(
            status_code=422,
            detail="Pertains To identity type and identity ID must be supplied together.",
        )
    if identity_type and identity_type not in {"CONTACT", "UNIT"}:
        raise HTTPException(
            status_code=422,
            detail="Pertains To identity type must be CONTACT or UNIT.",
        )

    clean_query = query.strip()

    filters = {
        "section_id": section_id,
        "category_id": category_id,
        "subcategory_id": subcategory_id,
        "document_type": document_type,
        "context_type": context_type,
        "mime_type": mime_type,
        "retention_type": retention_type,
        "pertains_to_type": pertains_to_type,
        "pertains_to_name": pertains_to_name,
        "pertains_to_identity_type": pertains_to_identity_type,
        "pertains_to_identity_id": pertains_to_identity_id,
        "office_file_id": office_file_id,
    }

    filters = {
        key: value.strip() if isinstance(value, str) else value
        for key, value in filters.items()
        if value is not None
        and (not isinstance(value, str) or value.strip())
    }

    if not clean_query and not filters:
        return {
            "query": "",
            "count": 0,
            "items": [],
        }

    try:
        results = search_documents(
            clean_query,
            filters=filters,
            limit=limit,
            mode=mode,
        )

    except Exception as exc:
        logger.exception("Document search failed.")

        raise HTTPException(
            status_code=503,
            detail="Document search is temporarily unavailable.",
        ) from exc

    # -----------------------------------------------------------------------
    # Draft attachment enrichment.
    # Preserve the existing approved-draft validation behaviour.
    # -----------------------------------------------------------------------

    asset_ids = []

    for item in results:
        if not isinstance(item, dict):
            continue

        asset_id = item.get("asset_id") or item.get("document_id")

        if asset_id:
            asset_ids.append(str(asset_id))

    draft_sources: dict[str, dict[str, Any]] = {}

    if asset_ids:
        bind_names = []
        bind_values: dict[str, str] = {}

        for index, asset_id in enumerate(dict.fromkeys(asset_ids)):
            key = f"asset_{index}"
            bind_names.append(f":{key}")
            bind_values[key] = asset_id

        rows = db.execute(
            text(f"""
                WITH draft_assets AS (
                    SELECT
                        dva.document_asset_id::text AS asset_id,
                        dva.draft_id::text AS draft_id,
                        dva.draft_version_id::text AS draft_version_id
                    FROM public.draft_version_attachments dva

                    UNION

                    SELECT
                        dv.document_asset_id::text AS asset_id,
                        dv.draft_id::text AS draft_id,
                        dv.id::text AS draft_version_id
                    FROM public.draft_versions dv
                    WHERE dv.document_asset_id IS NOT NULL
                )

                SELECT DISTINCT ON (da.asset_id)
                    da.asset_id,
                    d.id::text AS draft_id,
                    dv.id::text AS draft_version_id,
                    d.draft_number,
                    d.draft_title,
                    d.draft_status,
                    d.source_receipt_id::text AS source_receipt_id,
                    d.office_file_id::text AS office_file_id,
                    d.linked_work_task_id::text AS linked_work_task_id,
                    r.diary_number AS source_diary_number,
                    ofile.file_number AS office_file_number,
                    wt.task_number AS work_task_number

                FROM draft_assets da

                JOIN public.drafts d
                  ON d.id::text = da.draft_id

                JOIN public.draft_versions dv
                  ON dv.id::text = da.draft_version_id
                 AND dv.draft_id::text = d.id::text

                LEFT JOIN public.document_receipts r
                  ON r.id::text = d.source_receipt_id::text

                LEFT JOIN public.office_files ofile
                  ON ofile.id::text = d.office_file_id::text

                LEFT JOIN public.work_tasks wt
                  ON wt.id::text = d.linked_work_task_id::text

                WHERE da.asset_id IN ({", ".join(bind_names)})
                  AND upper(COALESCE(d.draft_status, '')) = 'APPROVED'
                  AND upper(COALESCE(dv.version_status, '')) = 'APPROVED'

                ORDER BY
                    da.asset_id,
                    dv.version_number DESC,
                    dv.created_at DESC
            """),
            bind_values,
        ).mappings().all()

        draft_sources = {
            str(row["asset_id"]): dict(row)
            for row in rows
        }

    visible_results = []

    for item in results:
        if not isinstance(item, dict):
            visible_results.append(item)
            continue

        context_type_value = str(
            item.get("context_type") or ""
        ).upper()

        asset_id = str(
            item.get("asset_id")
            or item.get("document_id")
            or ""
        )

        if context_type_value == "DRAFT":
            source = draft_sources.get(asset_id)

            # Suppress stale or unapproved draft index entries.
            if not source:
                continue

            item.update({
                "draft_id": source["draft_id"],
                "draft_version_id": source["draft_version_id"],
                "draft_number": source["draft_number"],
                "draft_title": source["draft_title"],
                "source_receipt_id": source["source_receipt_id"],
                "office_file_id": source["office_file_id"],
                "linked_work_task_id": source["linked_work_task_id"],
                "source_diary_number": source["source_diary_number"],
                "office_file_number": source["office_file_number"],
                "work_task_number": source["work_task_number"],
            })

        visible_results.append(item)

    return {
        "query": clean_query,
        "count": len(visible_results),
        "items": visible_results,
    }


# ---------------------------------------------------------------------------
# Document Search endpoint
# ---------------------------------------------------------------------------

@router.get("/documents")
def search_docs(
    user: Annotated[Any, Depends(get_current_user)],
    query: str = Query("", max_length=500, description="Search terms"),
    limit: int = Query(20, ge=1, le=100),
    section_id: str | None = Query(None),
    category_id: str | None = Query(None),
    subcategory_id: str | None = Query(None),
    document_type: str | None = Query(None),
    context_type: str | None = Query(None),
    mime_type: str | None = Query(None),
    retention_type: str | None = Query(
        None,
        pattern="^(TEMP|PERM)$",
    ),
    pertains_to_type: str | None = Query(
        None,
        pattern="^(EXTERNAL|INTERNAL)$",
    ),
    pertains_to_name: str | None = Query(None, max_length=255),
    pertains_to_identity_type: str | None = Query(None, pattern="^(CONTACT|UNIT)$"),
    pertains_to_identity_id: str | None = Query(None, min_length=1, max_length=100),
    office_file_id: str | None = Query(None),
    mode: str = Query(
        "all",
        pattern="^(all|and|phrase|fuzzy)$",
    ),
    db: Session = Depends(get_db),
):
    """Search indexed documents and their metadata."""

    return _perform_search(
        user=user,
        query=query,
        limit=limit,
        section_id=section_id,
        category_id=category_id,
        subcategory_id=subcategory_id,
        document_type=document_type,
        context_type=context_type,
        mime_type=mime_type,
        retention_type=retention_type,
        pertains_to_type=pertains_to_type,
        pertains_to_name=pertains_to_name,
        pertains_to_identity_type=pertains_to_identity_type,
        pertains_to_identity_id=pertains_to_identity_id,
        office_file_id=office_file_id,
        mode=mode,
        db=db,
    )


# ---------------------------------------------------------------------------
# Compatibility Search endpoint
# ---------------------------------------------------------------------------

@router.get("")
def search_root(
    user: Annotated[Any, Depends(get_current_user)],
    q: str = Query("", max_length=500, description="Search terms"),
    limit: int = Query(20, ge=1, le=100),
    section_id: str | None = Query(None),
    category_id: str | None = Query(None),
    subcategory_id: str | None = Query(None),
    document_type: str | None = Query(None),
    context_type: str | None = Query(None),
    mime_type: str | None = Query(None),
    pertains_to_type: str | None = Query(
        None,
        pattern="^(EXTERNAL|INTERNAL)$",
    ),
    pertains_to_name: str | None = Query(None, max_length=255),
    pertains_to_identity_type: str | None = Query(None, pattern="^(CONTACT|UNIT)$"),
    pertains_to_identity_id: str | None = Query(None, min_length=1, max_length=100),
    office_file_id: str | None = Query(None),
    mode: str = Query(
        "all",
        pattern="^(all|and|phrase|fuzzy)$",
    ),
    db: Session = Depends(get_db),
):
    """Compatibility route for existing Search callers."""

    return _perform_search(
        user=user,
        query=q,
        limit=limit,
        section_id=section_id,
        category_id=category_id,
        subcategory_id=subcategory_id,
        document_type=document_type,
        context_type=context_type,
        mime_type=mime_type,
        retention_type=None,
        pertains_to_type=pertains_to_type,
        pertains_to_name=pertains_to_name,
        pertains_to_identity_type=pertains_to_identity_type,
        pertains_to_identity_id=pertains_to_identity_id,
        office_file_id=office_file_id,
        mode=mode,
        db=db,
    )


# ---------------------------------------------------------------------------
# OpenSearch health endpoint
# ---------------------------------------------------------------------------

@router.get("/health")
def opensearch_health(
    user: Annotated[Any, Depends(get_current_user)],
    db: Session = Depends(get_db),
):
    """Return OpenSearch connectivity status to administrators."""

    _require_admin_search(db, user)

    result = health_check()

    if result.get("status") != "connected":
        raise HTTPException(
            status_code=503,
            detail="OpenSearch is not connected.",
        )

    return result
