import { API_BASE_URL } from './smartdmsApi';

export interface PertainsToIdentity {
  id: string;
  identity_type: 'CONTACT' | 'UNIT';
  identity_scope: 'EXTERNAL' | 'INTERNAL' | string;
  name: string;
  designation?: string | null;
  organization_name?: string | null;
  unit_name?: string | null;
}

export interface SearchResult {
  asset_id: string;
  filename: string;
  mime_type: string;
  location: string;
  match_snippet: string;
  context_type: string | null;
  context_id: string | null;
  file_size_bytes: number;
  draft_id?: string | null;
  draft_version_id?: string | null;
  draft_number?: string | null;
  draft_title?: string | null;
  source_receipt_id?: string | null;
  office_file_id?: string | null;
  linked_work_task_id?: string | null;
  source_diary_number?: string | null;
  office_file_number?: string | null;
  work_task_number?: string | number | null;
}

export async function searchDocuments(
  token: string,
  params: { query?: string; context_type?: string; mime_type?: string; section_id?: string; category_id?: string; subcategory_id?: string; retention_type?: 'TEMP' | 'PERM'; pertains_to_type?: 'EXTERNAL' | 'INTERNAL'; pertains_to_name?: string; pertains_to_identity_type?: 'CONTACT' | 'UNIT'; pertains_to_identity_id?: string; office_file_id?: string; mode?: 'all' | 'and' | 'phrase' | 'fuzzy' },
): Promise<{ count?: number; items?: SearchResult[]; total?: number; results?: SearchResult[] }> {
  const qs = new URLSearchParams();
  if (params.query) qs.set('query', params.query);
  if (params.context_type) qs.set('context_type', params.context_type);
  if (params.mime_type) qs.set('mime_type', params.mime_type);
  if (params.section_id) qs.set('section_id', params.section_id);
  if (params.category_id) qs.set('category_id', params.category_id);
  if (params.subcategory_id) qs.set('subcategory_id', params.subcategory_id);
  if (params.retention_type) qs.set('retention_type', params.retention_type);
  if (params.pertains_to_type) qs.set('pertains_to_type', params.pertains_to_type);
  if (params.pertains_to_name) qs.set('pertains_to_name', params.pertains_to_name);
  if (params.pertains_to_identity_type) qs.set('pertains_to_identity_type', params.pertains_to_identity_type);
  if (params.pertains_to_identity_id) qs.set('pertains_to_identity_id', params.pertains_to_identity_id);
  if (params.office_file_id) qs.set('office_file_id', params.office_file_id);
  if (params.mode) qs.set('mode', params.mode);

  const response = await fetch(`${API_BASE_URL}/api/search/documents?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error(`Search failed (${response.status})`);
  return response.json();
}


/** Search active contacts and internal organizational units for the Discover Pertains To autocomplete. */
export async function searchPertainsToIdentities(
  token: string,
  query: string,
  identityType: 'ALL' | 'CONTACT' | 'UNIT' = 'ALL',
  limit = 20,
): Promise<{ items: PertainsToIdentity[]; count: number }> {
  const qs = new URLSearchParams({
    q: query.trim(),
    identity_type: identityType,
    limit: String(limit),
  });
  const response = await fetch(`${API_BASE_URL}/api/search/identities?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    let detail = `Identity lookup failed (${response.status})`;
    try {
      const body = await response.json() as { detail?: string };
      if (body.detail) detail = body.detail;
    } catch { /* Keep the HTTP status message. */ }
    throw new Error(detail);
  }
  return response.json() as Promise<{ items: PertainsToIdentity[]; count: number }>;
}

export async function downloadFile(token: string, assetId: string, filename: string): Promise<void> {
  if (!assetId) throw new Error('Document asset ID is missing.');
  const response = await fetch(`${API_BASE_URL}/api/ingestion/files/${encodeURIComponent(assetId)}`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) throw new Error('Download failed');
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}