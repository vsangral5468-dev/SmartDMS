import { useEffect, useMemo, useState, type FormEvent } from "react";
import { API_BASE_URL } from "../services/smartdmsApi";
import type { ToastFn } from "../types";

type Option = { id: string; name: string; [key: string]: unknown };
type ReferenceItem = {
  id: string;
  diary_number?: string;
  file_number?: string;
  file_title?: string;
  subject?: string;
  sender_name_snapshot?: string;
  task_number?: string;
  title?: string;
  status?: string;
};
type ApprovalHistoryItem = {
  id: string;
  approval_sequence: number;
  approval_status: string;
  decision_remarks?: string | null;
  assigned_at?: string | null;
  decided_at?: string | null;
  approver_post_name?: string | null;
  approver_user_name?: string | null;
};
type Recipient = {
  id: string;
  recipient_name_snapshot: string;
  designation_snapshot?: string | null;
  recipient_role?: string | null;
  contact_id?: string | null;
  post_id?: string | null;
  contact_identity_scope?: string | null;
  address_snapshot?: string | null;
  contact_email?: string | null;
  contact_phone?: string | null;
};
type DraftAttachment = { id: string; asset_id: string; filename: string; mime_type?: string; file_size_bytes?: number; retention_type?: "TEMP" | "PERM"; index_in_search?: boolean; ocr_status?: string; };
type StagedAttachment = { key: string; file: File; retentionType: "TEMP" | "PERM"; indexInSearch: boolean };
type Draft = {
  id: string;
  draft_number: string;
  draft_title: string;
  subject?: string | null;
  reference_number?: string | null;
  reference_type?: string | null;
  draft_type?: string | null;
  draft_status: string;
  created_at: string;
  office_file_id?: string | null;
  source_receipt_id?: string | null;
  linked_work_task_id?: string | null;
  office_file_number?: string | null;
  source_diary_number?: string | null;
  work_task_number?: string | null;
  section_name?: string | null;
  category_name?: string | null;
  subcategory_name?: string | null;
  priority_name?: string | null;
  draft_nature?: string | null;
  approval_required?: boolean;
  current_version_id?: string | null;
  current_version?: { draft_content?: string; content_plain_text?: string; version_number?: number; version_status?: string } | null;
  recipients?: Recipient[];
  attachments?: DraftAttachment[];
  versions?: Array<{ id: string; version_number: number; version_status: string; draft_content?: string; created_at?: string; change_summary?: string }>;
  [key: string]: unknown;
};
type ContactDirectoryItem = {
  id: string;
  contact_name: string;
  contact_rank?: string | null;
  contact_type?: string | null;
  designation?: string | null;
  organization?: string | null;
  organization_name?: string | null;
  identity_scope?: "INTERNAL" | "EXTERNAL" | string;
  address?: string | null;
  email?: string | null;
  phone?: string | null;
  mobile_number?: string | null;
};
type StagedRecipient = {
  key: string;
  recipientId?: string;
  contactId?: string;
  postId?: string;
  name: string;
  designation: string;
  office: string;
  role: string;
  kind: "POST" | "INTERNAL_CONTACT" | "EXTERNAL_CONTACT";
  email?: string;
  phone?: string;
};

type OrganizationPost = {
  id: string;
  post_code: string;
  post_name: string;
  designation_name?: string | null;
  department_name?: string | null;
};

const inputClass = "w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100 disabled:cursor-not-allowed disabled:bg-slate-100";
const labelClass = "mb-1.5 block text-xs font-semibold uppercase tracking-wide text-slate-600";
const sectionClass = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition-shadow hover:shadow-md";
const primaryButton = "inline-flex items-center justify-center rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-50";
const secondaryButton = "inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50";

function statusClass(status: string) {
  switch (status) {
    case "APPROVED": return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "PENDING_APPROVAL": return "bg-amber-50 text-amber-700 ring-amber-200";
    case "REJECTED": return "bg-rose-50 text-rose-700 ring-rose-200";
    default: return "bg-slate-100 text-slate-700 ring-slate-200";
  }
}

type DraftSourceKind = "DAK" | "OFFICE_FILE" | "WORK_TASK";

type DraftsProps = {
  toast: ToastFn;
  onOpenSource: (kind: DraftSourceKind, id: string) => void;
};

export function Drafts({ toast, onOpenSource }: DraftsProps) {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [approvalQueue, setApprovalQueue] = useState<Draft[]>([]);
  const [masters, setMasters] = useState<{ sections: Option[]; categories: Option[]; subcategories: Option[]; natures: Option[]; priorities: Option[] }>({
    sections: [], categories: [], subcategories: [], natures: [], priorities: [],
  });
  const [officeFiles, setOfficeFiles] = useState<ReferenceItem[]>([]);
  const [dakReceipts, setDakReceipts] = useState<ReferenceItem[]>([]);
  const [workTasks, setWorkTasks] = useState<ReferenceItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [queueLoading, setQueueLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [view, setView] = useState<"drafts" | "approval">("drafts");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<Draft | null>(null);
  const [rejectReason, setRejectReason] = useState("");
  const [reviewBusy, setReviewBusy] = useState(false);
  const [editingReview, setEditingReview] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editSubject, setEditSubject] = useState("");
  const [editContent, setEditContent] = useState("");
  const [approvalHistory, setApprovalHistory] = useState<ApprovalHistoryItem[]>([]);
  const [editingRejected, setEditingRejected] = useState(false);
  const [stagedAttachments, setStagedAttachments] = useState<StagedAttachment[]>([]);
  const [attachmentPreview, setAttachmentPreview] = useState<{ url: string; name: string; mime: string } | null>(null);

  // Draft form state — follows the agreed field sequence.
  const [sectionId, setSectionId] = useState("");
  const [draftType, setDraftType] = useState("DAK_REPLY");
  const [categoryId, setCategoryId] = useState("");
  const [subcategoryId, setSubcategoryId] = useState("");
  const [officeFileId, setOfficeFileId] = useState("");
  const [dakId, setDakId] = useState("");
  const [workTaskId, setWorkTaskId] = useState("");
  const [referenceNumber, setReferenceNumber] = useState("");
  const [draftNatureId, setDraftNatureId] = useState("");
  const [draftTitle, setDraftTitle] = useState("");
  const [subject, setSubject] = useState("");
  const [priorityId, setPriorityId] = useState("");
  const [draftContent, setDraftContent] = useState("");
  const [approvalRequired, setApprovalRequired] = useState(true);
  const [fileQuery, setFileQuery] = useState("");
  const [dakQuery, setDakQuery] = useState("");
  const [taskQuery, setTaskQuery] = useState("");

  // Pertains To uses only existing Internal / External contact directory records.
  const [stagedRecipients, setStagedRecipients] = useState<StagedRecipient[]>([]);
  const [contactScope, setContactScope] = useState<"INTERNAL" | "EXTERNAL">("INTERNAL");
  const [contactQuery, setContactQuery] = useState("");
  const [contactOptions, setContactOptions] = useState<ContactDirectoryItem[]>([]);
  const [contactSearchBusy, setContactSearchBusy] = useState(false);
  const [postQuery, setPostQuery] = useState("");
  const [postOptions, setPostOptions] = useState<OrganizationPost[]>([]);
  const [postSearchBusy, setPostSearchBusy] = useState(false);

  const token = () => localStorage.getItem("smartdms_access_token");
 

 async function requestJson<T>(
  url: string,
  init: RequestInit = {}
): Promise<T> {
  const headers = new Headers(init.headers);

  const accessToken = token();

  if (accessToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${accessToken}`);
  }

  if (
    init.body &&
    !(init.body instanceof FormData) &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`${API_BASE_URL}${url}`, {
    ...init,
    headers,
  });

  const responseText = await response.text();

  let data: any = null;

  try {
    data = responseText ? JSON.parse(responseText) : null;
  } catch {
    data = responseText;
  }

  if (!response.ok) {
    const message =
      data?.detail ||
      data?.message ||
      data ||
      `Request failed (${response.status})`;

    throw new Error(
      typeof message === "string"
        ? message
        : JSON.stringify(message)
    );
  }

  return data as T;
}

  async function loadDrafts() {
    setLoading(true);
    try {
      const data = await requestJson<{ items?: Draft[] }>(`/api/drafts?limit=300`);
      setDrafts(data.items || []);
    } catch (error) {
      toast(`Could not load drafts: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally {
      setLoading(false);
    }
  }

  async function loadMasters() {
    try {
      const [sections, natures, priorities] = await Promise.all([
        requestJson<{ items?: Option[] }>("/api/drafts/masters/organization-units"),
        requestJson<{ items?: Option[] }>("/api/drafts/masters/draft-natures"),
        requestJson<{ items?: Option[] }>("/api/drafts/masters/priority-levels"),
      ]);
      setMasters((old) => ({
        ...old,
        sections: sections.items || [],
        natures: natures.items || [],
        priorities: priorities.items || [],
      }));
    } catch (error) {
      toast(`Could not load draft masters: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }

  async function loadCategories(id: string) {
    if (!id) { setMasters((m) => ({ ...m, categories: [], subcategories: [] })); return; }
    try {
      const data = await requestJson<{ items?: Option[] }>(`/api/drafts/masters/subject-categories?section_id=${encodeURIComponent(id)}`);
      setMasters((m) => ({ ...m, categories: data.items || [], subcategories: [] }));
    } catch (error) {
      toast(`Could not load categories: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }

  async function loadSubcategories(id: string) {
    if (!id) { setMasters((m) => ({ ...m, subcategories: [] })); return; }
    try {
      const data = await requestJson<{ items?: Option[] }>(`/api/drafts/masters/subcategories?section_id=${encodeURIComponent(id)}`);
      setMasters((m) => ({ ...m, subcategories: data.items || [] }));
    } catch (error) {
      toast(`Could not load subcategories: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }

  async function searchContacts(query: string, scope: "INTERNAL" | "EXTERNAL" = contactScope) {
    setContactQuery(query);
    if (!query.trim()) { setContactOptions([]); return; }
    setContactSearchBusy(true);
    try {
      const data = await requestJson<{ items?: ContactDirectoryItem[] }>(
        `/api/contacts?q=${encodeURIComponent(query)}&identity_scope=${scope}&active_only=true&limit=200`
      );
      setContactOptions(data.items || []);
    } catch (error) {
      toast(`Contact search failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally {
      setContactSearchBusy(false);
    }
  }

  function toggleContactRecipient(contact: ContactDirectoryItem, checked: boolean) {
    const kind = contactScope === "INTERNAL" ? "INTERNAL_CONTACT" : "EXTERNAL_CONTACT";
    setStagedRecipients((items) => {
      if (!checked) return items.filter((item) => item.contactId !== contact.id);
      if (items.some((item) => item.contactId === contact.id)) return items;
      return [...items, {
        key: `contact-${contact.id}`,
        contactId: contact.id,
        name: contact.contact_name,
        designation: contact.designation || contact.contact_rank || "",
        office: contact.organization || contact.organization_name || "",
        email: contact.email || "",
        phone: contact.phone || contact.mobile_number || "",
        role: "TO",
        kind,
      }];
    });
  }

  async function searchOrganizationPosts(query: string) {
    setPostQuery(query);
    if (!query.trim()) { setPostOptions([]); return; }
    setPostSearchBusy(true);
    try {
      const data = await requestJson<{ items?: OrganizationPost[] }>(
        `/api/drafts/references/organization-posts?q=${encodeURIComponent(query)}`
      );
      setPostOptions(data.items || []);
    } catch (error) {
      toast(`Post directory search failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally {
      setPostSearchBusy(false);
    }
  }

  function togglePostRecipient(post: OrganizationPost, checked: boolean) {
    setStagedRecipients((items) => {
      if (!checked) return items.filter((item) => item.postId !== post.id);
      if (items.some((item) => item.postId === post.id)) return items;
      return [...items, {
        key: `post-${post.id}`, postId: post.id, name: post.post_name,
        designation: post.designation_name || "", office: post.department_name || "",
        role: "TO", kind: "POST",
      }];
    });
  }

  async function searchFiles(query: string) {
    setFileQuery(query);
    if (!query.trim() || !sectionId) { setOfficeFiles([]); return; }
    try {
      const data = await requestJson<{ items?: ReferenceItem[] }>(`/api/drafts/references/office-files?q=${encodeURIComponent(query)}&section_id=${encodeURIComponent(sectionId)}`);
      setOfficeFiles(data.items || []);
    } catch (error) {
      toast(`Office File search failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }

  async function searchDaks(query: string) {
    setDakQuery(query);
    if (!query.trim() || !officeFileId) { setDakReceipts([]); return; }
    try {
      const data = await requestJson<{ items?: ReferenceItem[] }>(`/api/drafts/references/dak-receipts?q=${encodeURIComponent(query)}&office_file_id=${encodeURIComponent(officeFileId)}`);
      setDakReceipts(data.items || []);
    } catch (error) {
      toast(`DAK search failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }

  async function searchTasks(query: string) {
    setTaskQuery(query);
    if (!query.trim() || !officeFileId) { setWorkTasks([]); return; }
    try {
      const data = await requestJson<{ items?: ReferenceItem[] }>(`/api/drafts/references/work-tasks/${encodeURIComponent(officeFileId)}?q=${encodeURIComponent(query)}`);
      setWorkTasks(data.items || []);
    } catch (error) {
      toast(`Work Task search failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }

  async function loadApprovalQueue() {
    setQueueLoading(true);
    try {
      const data = await requestJson<{ items?: Draft[] }>("/api/drafts/admin/approval-queue?limit=300");
      setApprovalQueue(data.items || []);
    } catch (error) {
      toast(`Approval queue unavailable: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally {
      setQueueLoading(false);
    }
  }

  useEffect(() => {
    void loadDrafts();
    void loadMasters();
  }, []);

  useEffect(() => { void loadCategories(sectionId); }, [sectionId]);
  useEffect(() => { void loadSubcategories(categoryId); }, [categoryId]);

  const visibleDrafts = useMemo(() => drafts.filter((draft) => {
    const matchesStatus = statusFilter === "ALL" || draft.draft_status === statusFilter;
    const text = `${draft.draft_number} ${draft.draft_title} ${draft.subject || ""}`.toLowerCase();
    return matchesStatus && text.includes(search.toLowerCase());
  }), [drafts, statusFilter, search]);

  function resetForm() {
    setSectionId(""); setDraftType("DAK_REPLY"); setCategoryId(""); setSubcategoryId("");
    setOfficeFileId(""); setDakId(""); setWorkTaskId(""); setReferenceNumber("");
    setDraftNatureId(""); setDraftTitle(""); setSubject(""); setPriorityId("");
    setDraftContent(""); setApprovalRequired(true); setFileQuery(""); setDakQuery(""); setTaskQuery("");
    setOfficeFiles([]); setDakReceipts([]); setWorkTasks([]); setStagedRecipients([]);
    setContactScope("INTERNAL"); setContactQuery(""); setContactOptions([]); setContactSearchBusy(false);
    setPostQuery(""); setPostOptions([]); setPostSearchBusy(false);
    setStagedAttachments([]);
  }

  async function uploadDraftAttachments(draftId: string, files: StagedAttachment[]) {
    const accessToken = token();
    if (!accessToken && files.length) throw new Error("Login session missing; sign in again before uploading attachments.");
    for (const item of files) {
      const form = new FormData();
      form.append("file", item.file);
      form.append("context_type", "DRAFT");
      form.append("context_id", draftId);
      form.append("retention_type", item.retentionType);
      form.append("index_in_search", String(item.indexInSearch));
      const response = await fetch(`${API_BASE_URL}/api/ingestion/upload-and-index`, {
        method: "POST", headers: { Authorization: `Bearer ${accessToken}` }, body: form,
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => "Upload failed");
        throw new Error(`${item.file.name}: ${detail}`);
      }
    }
  }

  async function previewDraftAttachment(assetId: string, filename: string, mimeType = "") {
    const accessToken = token();
    if (!accessToken) { toast("Your login session is missing. Sign in again.", "error"); return; }
    try {
      const response = await fetch(`${API_BASE_URL}/api/ingestion/files/${encodeURIComponent(assetId)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) throw new Error(`Preview failed (${response.status})`);
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      setAttachmentPreview({ url, name: filename, mime: blob.type || mimeType || "application/octet-stream" });
    } catch (error) {
      toast(`Could not preview attachment: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }

  function closeAttachmentPreview() {
    if (attachmentPreview?.url) URL.revokeObjectURL(attachmentPreview.url);
    setAttachmentPreview(null);
  }

  async function downloadDraftAttachment(assetId: string, filename: string) {
    const accessToken = token();
    if (!accessToken) { toast("Your login session is missing. Sign in again.", "error"); return; }
    try {
      const response = await fetch(`${API_BASE_URL}/api/ingestion/files/${encodeURIComponent(assetId)}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!response.ok) throw new Error(`Download failed (${response.status})`);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = objectUrl; anchor.download = filename; anchor.click();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
    } catch (error) {
      toast(`Could not download attachment: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!sectionId || !officeFileId || !draftNatureId || !draftTitle.trim() || !draftContent.trim()) {
      toast("Complete all required fields before creating the draft.", "error"); return;
    }
    if (draftType === "DAK_REPLY" && !dakId) { toast("Select the registered DAK for this reply.", "error"); return; }
    if (draftType === "WORK_TASK" && !workTaskId) { toast("Select the related Work Task.", "error"); return; }
    if (draftType === "FILE_CORRESPONDENCE" && !referenceNumber.trim()) {
      // The reference number is optional by the agreed workflow.
    }
    const form = new FormData();
    form.append("draft_title", draftTitle.trim());
    form.append("draft_content", draftContent);
    form.append("draft_type", draftType);
    form.append("draft_nature_id", draftNatureId);
    form.append("section_id", sectionId);
    form.append("office_file_id", officeFileId);
    form.append("category_id", categoryId);
    form.append("subcategory_id", subcategoryId);
    if (subject.trim()) form.append("subject", subject.trim());
    if (priorityId) form.append("priority_id", priorityId);
    if (draftType === "DAK_REPLY") form.append("source_receipt_id", dakId);
    if (draftType === "WORK_TASK") form.append("linked_work_task_id", workTaskId);
    if (draftType === "FILE_CORRESPONDENCE" && referenceNumber.trim()) form.append("reference_number", referenceNumber.trim());
    form.append("approval_required", String(approvalRequired));

    setCreating(true);
    try {
      const created = await requestJson<{ id: string; draft_number: string; draft_status: string }>("/api/drafts", { method: "POST", body: form });
      // Attachments are persisted against the created current version. DRAFT uploads are never indexed immediately.
      let attachmentFailure = "";
      try { await uploadDraftAttachments(created.id, stagedAttachments); }
      catch (error) { attachmentFailure = error instanceof Error ? error.message : String(error); }
      // Persist each staged recipient after the draft exists.
      const recipientFailures: string[] = [];
      for (const recipient of stagedRecipients) {
        const body = new FormData();
        body.append("recipient_name_snapshot", recipient.name);
        body.append("recipient_role", recipient.role);
        body.append("recipient_source", recipient.kind);
        if (recipient.kind === "POST" && recipient.postId) body.append("post_id", recipient.postId);
        else if (recipient.contactId) body.append("contact_id", recipient.contactId);
        if (recipient.designation) body.append("designation_snapshot", recipient.designation);
        if (recipient.office) body.append("address_snapshot", recipient.office);
        if (recipient.email) body.append("email_snapshot", recipient.email);
        if (recipient.phone) body.append("mobile_snapshot", recipient.phone);
        try {
          await requestJson(`/api/drafts/${created.id}/recipients`, { method: "POST", body });
        } catch {
          recipientFailures.push(recipient.name);
        }
      }
      if (recipientFailures.length || attachmentFailure) {
        const problems = [recipientFailures.length ? `Recipients not saved: ${recipientFailures.join(", ")}` : "", attachmentFailure ? `Attachment upload issue: ${attachmentFailure}` : ""].filter(Boolean).join(". ");
        toast(`Draft ${created.draft_number} was saved as Working, but ${problems}. It was not submitted; reopen it to finish the missing items.`, "error");
      } else {
        if (approvalRequired) {
          await requestJson(`/api/drafts/${created.id}/resubmit`, { method: "POST" });
          toast(`Draft ${created.draft_number} and its attachments submitted to Admin Approval.`, "success");
        } else {
          toast(`Draft ${created.draft_number} saved as a Working draft${stagedAttachments.length ? ` with ${stagedAttachments.length} attachment(s)` : ""}.`, "success");
        }
      }
      resetForm(); setFormOpen(false);
      await loadDrafts();
      if (approvalRequired && !recipientFailures.length && !attachmentFailure) await loadApprovalQueue();
    } catch (error) {
      toast(`Draft creation failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally {
      setCreating(false);
    }
  }

  async function openDetails(draft: Draft) {
    try {
      const [data, approvalData] = await Promise.all([
        requestJson<Draft>(`/api/drafts/${draft.id}`),
        requestJson<{ items?: ApprovalHistoryItem[] }>(`/api/approvals/drafts/${draft.id}`).catch(() => ({ items: [] })),
      ]);
      setSelected(data);
      setApprovalHistory(approvalData.items || []);
      setRejectReason("");
      setEditingReview(false);
      setEditingRejected(false);
      setEditTitle(data.draft_title || "");
      setEditSubject(data.subject || "");
      setEditContent(data.current_version?.draft_content || data.current_version?.content_plain_text || data.versions?.[0]?.draft_content || "");
    } catch (error) {
      toast(`Could not open draft: ${error instanceof Error ? error.message : String(error)}`, "error");
    }
  }

  async function saveRejectedRevision(draft: Draft) {
    if (!editTitle.trim() || !editContent.trim()) {
      toast("Draft title and content are required.", "error");
      return;
    }
    setReviewBusy(true);
    try {
      const body = new FormData();
      body.append("draft_title", editTitle.trim());
      body.append("subject", editSubject.trim());
      body.append("draft_content", editContent);
      body.append("change_summary", "Author corrections after rejection");
      // Save the revised correspondence first; then synchronize its directory-backed recipients.
      await requestJson(`/api/drafts/${draft.id}/revision`, { method: "POST", body });
      await uploadDraftAttachments(draft.id, stagedAttachments);
      const original = draft.recipients || [];
      const identityOf = (item: { post_id?: string | null; contact_id?: string | null; postId?: string; contactId?: string }) =>
        item.post_id ? `POST:${item.post_id}` :
        item.postId ? `POST:${item.postId}` :
        item.contact_id ? `CONTACT:${item.contact_id}` :
        item.contactId ? `CONTACT:${item.contactId}` : null;

      const stagedById = new Map<string, StagedRecipient>(
        stagedRecipients.filter((r) => r.recipientId).map((r) => [r.recipientId!, r] as [string, StagedRecipient])
      );
      const stagedByIdentity = new Map<string, StagedRecipient>();
      for (const recipient of stagedRecipients) {
        const identity = identityOf(recipient);
        if (identity) stagedByIdentity.set(identity, recipient);
      }
      for (const old of original) {
        const identity = identityOf(old);
        const staged = stagedById.get(old.id) || (identity ? stagedByIdentity.get(identity) : undefined);
        if (!staged && identity) {
          await requestJson(`/api/drafts/${draft.id}/recipients/${old.id}`, { method: "DELETE" });
        } else if (staged && (old.recipient_role || "TO").toUpperCase() !== staged.role) {
          const roleBody = new FormData();
          roleBody.append("recipient_role", staged.role);
          await requestJson(`/api/drafts/${draft.id}/recipients/${old.id}`, { method: "PATCH", body: roleBody });
        }
      }

      const existingIdentities = new Set<string>(
        original.map(identityOf).filter((identity): identity is string => Boolean(identity))
      );
      for (const recipient of stagedRecipients) {
        const identity = identityOf(recipient);
        if (recipient.recipientId || (identity && existingIdentities.has(identity))) continue;
        const recipientBody = new FormData();
        recipientBody.append("recipient_name_snapshot", recipient.name);
        recipientBody.append("recipient_role", recipient.role);
        recipientBody.append("recipient_source", recipient.kind);
        if (recipient.kind === "POST" && recipient.postId) recipientBody.append("post_id", recipient.postId);
        else if (recipient.contactId) recipientBody.append("contact_id", recipient.contactId);
        if (recipient.designation) recipientBody.append("designation_snapshot", recipient.designation);
        if (recipient.office) recipientBody.append("address_snapshot", recipient.office);
        if (recipient.email) recipientBody.append("email_snapshot", recipient.email);
        if (recipient.phone) recipientBody.append("mobile_snapshot", recipient.phone);
        await requestJson(`/api/drafts/${draft.id}/recipients`, { method: "POST", body: recipientBody });
      }
      await requestJson(`/api/drafts/${draft.id}/resubmit`, { method: "POST" });
      toast("Corrected draft and attachments resubmitted to Admin Approval.", "success");
      setStagedAttachments([]);
      setEditingRejected(false);
      setSelected(null);
      await loadDrafts();
    } catch (error) {
      toast(`Could not save corrected draft: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally {
      setReviewBusy(false);
    }
  }

  async function saveAdminRevision(draft: Draft) {
    if (!editTitle.trim() || !editContent.trim()) {
      toast("Draft title and content are required for a revision.", "error");
      return;
    }
    setReviewBusy(true);
    try {
      const body = new FormData();
      body.append("draft_title", editTitle.trim());
      body.append("subject", editSubject.trim());
      body.append("draft_content", editContent);
      body.append("change_summary", "Revised by Admin");
      await requestJson(`/api/drafts/${draft.id}/review/edit`, { method: "PATCH", body });
      toast("New draft version saved and returned to the approval queue.", "success");
      setEditingReview(false);
      setSelected(null);
      await loadApprovalQueue();
      await loadDrafts();
    } catch (error) {
      toast(`Could not save revision: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally {
      setReviewBusy(false);
    }
  }

  async function approveDraft(draft: Draft) {
    setReviewBusy(true);
    try {
      await requestJson(`/api/drafts/${draft.id}/review/approve`, { method: "POST" });
      toast("Draft version approved.", "success");
      setSelected(null); await loadApprovalQueue(); await loadDrafts();
    } catch (error) {
      toast(`Approval failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally { setReviewBusy(false); }
  }

  async function rejectDraft(draft: Draft) {
    if (rejectReason.trim().length < 3) { toast("Enter a rejection reason (at least 3 characters).", "error"); return; }
    setReviewBusy(true);
    try {
      const body = new FormData(); body.append("reason", rejectReason.trim());
      await requestJson(`/api/drafts/${draft.id}/review/reject`, { method: "POST", body });
      toast("Draft rejected with reason recorded.", "success");
      setSelected(null); setRejectReason(""); await loadApprovalQueue(); await loadDrafts();
    } catch (error) {
      toast(`Rejection failed: ${error instanceof Error ? error.message : String(error)}`, "error");
    } finally { setReviewBusy(false); }
  }

  const count = (status: string) => drafts.filter((draft) => draft.draft_status === status).length;

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-6 p-4 md:p-6">
      <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 md:flex-row md:items-center md:justify-between">
        <div>
          <div className="mb-1 text-xs font-semibold uppercase tracking-[0.18em] text-blue-700">SmartDMS · Correspondence</div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 md:text-3xl">Outgoing Drafts</h1>
          <p className="mt-1 text-sm text-slate-500">Prepare, review and track official correspondence drafts.</p>
        </div>
        <button className={primaryButton} onClick={() => setFormOpen((open) => !open)}>
          {formOpen ? "Close form" : "+ Create new draft"}
        </button>
      </header>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {[
          { label: "All drafts", value: drafts.length },
          { label: "Working", value: count("WORKING") + count("DRAFT") },
          { label: "Pending approval", value: count("PENDING_APPROVAL") },
          { label: "Approved", value: count("APPROVED") },
        ].map((item) => (
          <div key={item.label} className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-slate-500">{item.label}</div>
            <div className="mt-2 text-2xl font-bold tabular-nums text-slate-900">{item.value}</div>
          </div>
        ))}
      </div>

      <nav className="flex flex-wrap gap-2 border-b border-slate-200">
        <button onClick={() => setView("drafts")} className={`border-b-2 px-4 py-3 text-sm font-semibold ${view === "drafts" ? "border-blue-700 text-blue-800" : "border-transparent text-slate-500 hover:text-slate-800"}`}>Draft register</button>
        <button onClick={() => { setView("approval"); void loadApprovalQueue(); }} className={`border-b-2 px-4 py-3 text-sm font-semibold ${view === "approval" ? "border-blue-700 text-blue-800" : "border-transparent text-slate-500 hover:text-slate-800"}`}>Admin approval queue</button>
      </nav>

      {formOpen && view === "drafts" && (
        <form onSubmit={handleCreate} className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0 space-y-5">
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-blue-950 px-5 py-5 text-white md:px-7">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-[11px] font-semibold uppercase tracking-[0.2em] text-blue-200">SmartDMS · Document workspace</div>
                  <h2 className="mt-1 text-xl font-bold tracking-tight md:text-2xl">Create outgoing correspondence</h2>
                  <p className="mt-1 max-w-2xl text-sm text-slate-300">Build the draft, link its source record, add recipients and supporting files, then send it through the existing approval workflow.</p>
                </div>
                <span className="rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-xs font-semibold text-blue-100">New draft</span>
              </div>
              <div className="mt-5 grid grid-cols-2 gap-2 text-xs sm:grid-cols-4">
                {[["01", "Classification"], ["02", "Source record"], ["03", "Recipients"], ["04", "Content & files"]].map(([number, label]) => (
                  <div key={number} className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-3 py-2">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-400/20 font-bold text-blue-100">{number}</span>
                    <span className="font-medium text-slate-200">{label}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="border-t border-slate-100 bg-slate-50 px-5 py-3 text-xs text-slate-600 md:px-7">
              Complete the sections in order. Required fields are marked with <span className="font-bold text-rose-600">*</span>. Your draft remains editable until it is submitted.
            </div>
          </div>

          <section className={sectionClass}>
            <div className="mb-4 flex items-center gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-800">01</span>
              <div><h2 className="font-semibold text-slate-900">Classification and draft type</h2><p className="text-xs text-slate-500">Choose the responsible section and correspondence workflow.</p></div>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
              <div><label className={labelClass}>Section *</label><select className={inputClass} value={sectionId} required onChange={(e) => { setSectionId(e.target.value); setCategoryId(""); setSubcategoryId(""); setOfficeFileId(""); setOfficeFiles([]); }}><option value="">Select section</option>{masters.sections.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
              <div><label className={labelClass}>Draft type *</label><select className={inputClass} value={draftType} required onChange={(e) => { setDraftType(e.target.value); setDakId(""); setWorkTaskId(""); setReferenceNumber(""); }}><option value="DAK_REPLY">Reply to Registered Correspondence (DAK)</option><option value="FILE_CORRESPONDENCE">New Correspondence on Office File</option><option value="WORK_TASK">Draft Related to Work Task</option></select></div>
              <div><label className={labelClass}>Category *</label><select className={inputClass} value={categoryId} disabled={!sectionId} onChange={(e) => { setCategoryId(e.target.value); setSubcategoryId(""); }}><option value="">Select category</option>{masters.categories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
              <div><label className={labelClass}>Subcategory *</label><select className={inputClass} value={subcategoryId} disabled={!categoryId} onChange={(e) => setSubcategoryId(e.target.value)}><option value="">Select subcategory</option>{masters.subcategories.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
            </div>
          </section>

          <section className={sectionClass}>
            <div className="mb-4 flex items-center gap-3">
              <span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-800">02</span>
              <div><h2 className="font-semibold text-slate-900">Office file and source reference</h2><p className="text-xs text-slate-500">References are restricted to the selected section and office file.</p></div>
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div>
                <label className={labelClass}>Search office file *</label>
                <input className={inputClass} value={fileQuery} onChange={(e) => void searchFiles(e.target.value)} placeholder="Search by file number or title…" disabled={!sectionId} />
                <select className={`${inputClass} mt-2`} value={officeFileId} required onChange={(e) => { setOfficeFileId(e.target.value); setDakId(""); setWorkTaskId(""); setDakReceipts([]); setWorkTasks([]); }}><option value="">Select office file</option>{officeFiles.map((f) => <option key={f.id} value={f.id}>{f.file_number} — {f.file_title}</option>)}</select>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Selected source workflow</div>
                <p className="mt-1 text-sm font-medium text-slate-800">{draftType === "DAK_REPLY" ? "Reply to a registered DAK" : draftType === "WORK_TASK" ? "Draft linked to a Work Task" : "New correspondence on this Office File"}</p>
                {draftType === "DAK_REPLY" && <><label className={`${labelClass} mt-3`}>Search registered DAK *</label><input className={inputClass} value={dakQuery} onChange={(e) => void searchDaks(e.target.value)} disabled={!officeFileId} placeholder="Search diary number, subject or sender…" /><select className={`${inputClass} mt-2`} value={dakId} required onChange={(e) => setDakId(e.target.value)}><option value="">Select registered DAK</option>{dakReceipts.map((r) => <option key={r.id} value={r.id}>{r.diary_number} — {r.subject || "No subject"}</option>)}</select></>}
                {draftType === "WORK_TASK" && <><label className={`${labelClass} mt-3`}>Search work task *</label><input className={inputClass} value={taskQuery} onChange={(e) => void searchTasks(e.target.value)} disabled={!officeFileId} placeholder="Search task number or title…" /><select className={`${inputClass} mt-2`} value={workTaskId} required onChange={(e) => setWorkTaskId(e.target.value)}><option value="">Select work task</option>{workTasks.map((t) => <option key={t.id} value={t.id}>{t.task_number} — {t.title} ({t.status})</option>)}</select><p className="mt-1 text-xs text-slate-500">Both approved and unapproved tasks are included.</p></>}
                {draftType === "FILE_CORRESPONDENCE" && <><label className={`${labelClass} mt-3`}>Manual reference number (optional)</label><input className={inputClass} value={referenceNumber} onChange={(e) => setReferenceNumber(e.target.value)} placeholder="Enter an external reference number" /></>}
              </div>
            </div>
          </section>

          <section className={sectionClass}>
            <div className="mb-4 flex items-center gap-3"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-800">03</span><div><h2 className="font-semibold text-slate-900">Draft nature and Pertains To</h2><p className="text-xs text-slate-500">Identify the nature of the draft and the intended recipients.</p></div></div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div><label className={labelClass}>Draft nature *</label><select className={inputClass} value={draftNatureId} required onChange={(e) => setDraftNatureId(e.target.value)}><option value="">Select draft nature</option>{masters.natures.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
            </div>
            <div className="mt-4 rounded-lg border border-slate-200 p-4">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div><h3 className="text-sm font-semibold text-slate-800">Pertains To · Recipients</h3><p className="text-xs text-slate-500">Select one or more organization posts and/or Internal or External contacts.</p></div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">{stagedRecipients.length} selected</span>
              </div>
              <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
                <label className={labelClass}>Organization Post / Office</label>
                <input className={inputClass} value={postQuery} onChange={(e) => void searchOrganizationPosts(e.target.value)} placeholder="Search post name, post code, designation or department…" />
                {postSearchBusy && <p className="mt-2 text-xs text-slate-500">Searching organization posts…</p>}
                {!postSearchBusy && postQuery.trim() && postOptions.length === 0 && <p className="mt-2 text-xs text-slate-500">No active organization posts found.</p>}
                {postOptions.length > 0 && <div className="mt-2 max-h-48 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                  {postOptions.map((post) => <label key={post.id} className="flex cursor-pointer items-start gap-2 rounded-md p-2 hover:bg-slate-50">
                    <input type="checkbox" className="mt-0.5 h-4 w-4" checked={stagedRecipients.some((item) => item.postId === post.id)} onChange={(e) => togglePostRecipient(post, e.target.checked)} />
                    <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-slate-800">{post.post_name}</span><span className="block text-xs text-slate-500">{[post.post_code, post.designation_name, post.department_name].filter(Boolean).join(" · ")}</span></span>
                  </label>)}
                </div>}
              </div>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div>
                  <label className={labelClass}>Contact directory</label>
                  <select className={inputClass} value={contactScope} onChange={(e) => { const scope = e.target.value as "INTERNAL" | "EXTERNAL"; setContactScope(scope); setContactQuery(""); setContactOptions([]); }}>
                    <option value="INTERNAL">Internal contacts</option><option value="EXTERNAL">External contacts</option>
                  </select>
                </div>
                <div className="md:col-span-2">
                  <label className={labelClass}>Search {contactScope === "INTERNAL" ? "internal" : "external"} contacts</label>
                  <input className={inputClass} value={contactQuery} onChange={(e) => void searchContacts(e.target.value)} placeholder="Search by contact name, designation or organization…" />
                </div>
              </div>
              {contactSearchBusy && <p className="mt-2 text-xs text-slate-500">Searching contacts…</p>}
              {!contactSearchBusy && contactQuery.trim() && contactOptions.length === 0 && <p className="mt-2 text-xs text-slate-500">No active {contactScope.toLowerCase()} contacts found.</p>}
              {contactOptions.length > 0 && <div className="mt-3 max-h-64 space-y-1 overflow-y-auto rounded-lg border border-slate-200 p-2">
                {contactOptions.map((contact) => <label key={contact.id} className="flex cursor-pointer items-start gap-2 rounded-md p-2 hover:bg-slate-50">
                  <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700" checked={stagedRecipients.some((item) => item.contactId === contact.id)} onChange={(e) => toggleContactRecipient(contact, e.target.checked)} />
                  <span className="min-w-0 flex-1"><span className="block text-sm font-medium text-slate-800">{contact.contact_name}</span><span className="block text-xs text-slate-500">{[contact.designation || contact.contact_rank, contact.organization || contact.organization_name, contact.contact_type].filter(Boolean).join(" · ")}</span></span>
                </label>)}
              </div>}
              {stagedRecipients.length > 0 && <div className="mt-3 space-y-2"><div className="text-xs font-semibold uppercase tracking-wide text-slate-600">Selected recipients</div>{stagedRecipients.map((r) => <div key={r.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900"><span className="min-w-0 flex-1"><span className="font-semibold">{r.name}</span>{r.designation ? ` · ${r.designation}` : ""}{r.office ? ` · ${r.office}` : ""}<span className="ml-1 text-blue-600">({r.kind === "POST" ? "Office/Post" : r.kind === "INTERNAL_CONTACT" ? "Internal contact" : "External contact"})</span></span><select aria-label={`Recipient role for ${r.name}`} className="rounded-md border border-blue-200 bg-white px-2 py-1" value={r.role} onChange={(e) => setStagedRecipients((items) => items.map((item) => item.key === r.key ? { ...item, role: e.target.value } : item))}><option value="TO">To</option><option value="CC">CC</option><option value="BCC">BCC</option></select><button type="button" className="font-bold text-blue-700 hover:text-red-600" aria-label={`Remove ${r.name}`} onClick={() => setStagedRecipients((items) => items.filter((x) => x.key !== r.key))}>Remove</button></div>)}</div>}
            </div>
          </section>

          <section className={sectionClass}>
            <div className="mb-4 flex items-center gap-3"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-blue-100 text-xs font-bold text-blue-800">04</span><div><h2 className="font-semibold text-slate-900">Correspondence content</h2><p className="text-xs text-slate-500">Enter the subject and prepare the draft text.</p></div></div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
              <div className="md:col-span-2"><label className={labelClass}>Draft title *</label><input className={inputClass} value={draftTitle} required maxLength={500} onChange={(e) => setDraftTitle(e.target.value)} placeholder="Enter a clear draft title" /></div>
              <div><label className={labelClass}>Priority</label><select className={inputClass} value={priorityId} onChange={(e) => setPriorityId(e.target.value)}><option value="">Select priority</option>{masters.priorities.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></div>
              <div className="md:col-span-3"><label className={labelClass}>Subject</label><input className={inputClass} value={subject} maxLength={500} onChange={(e) => setSubject(e.target.value)} placeholder="Subject of the correspondence" /></div>
              <div className="md:col-span-3"><label className={labelClass}>Draft content *</label><textarea className={`${inputClass} min-h-[360px] resize-y rounded-xl bg-slate-50/70 px-4 py-4 text-[14px] leading-8 focus:bg-white`} value={draftContent} required onChange={(e) => setDraftContent(e.target.value)} placeholder="Write the complete draft correspondence here…" /></div>
            </div>
          </section>

          <section className={sectionClass}>
            <div className="mb-3"><h2 className="font-semibold text-slate-900">Supporting attachments</h2><p className="text-xs text-slate-500">Add multiple files. You can remove a selected file before saving. OCR indexing starts only after Admin Approval.</p></div>
            <input type="file" multiple className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-50 file:px-3 file:py-2 file:text-sm file:font-semibold file:text-blue-800" onChange={(e) => { const added = (Array.from(e.currentTarget.files || []) as File[]).map(file => ({ key: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`, file, retentionType: "TEMP" as const, indexInSearch: true })); setStagedAttachments(items => [...items, ...added]); e.currentTarget.value = ""; }} />
            {stagedAttachments.length > 0 && <div className="mt-3 space-y-2">{stagedAttachments.map(item => <div key={item.key} className="grid grid-cols-1 items-center gap-2 rounded-lg border border-slate-200 p-3 md:grid-cols-[minmax(0,1fr)_130px_150px_auto]"><div className="min-w-0"><div className="truncate text-sm font-medium text-slate-800">{item.file.name}</div><div className="text-xs text-slate-500">{(item.file.size / 1024 / 1024).toFixed(2)} MB</div></div><select className={inputClass} value={item.retentionType} onChange={e => setStagedAttachments(items => items.map(x => x.key === item.key ? {...x, retentionType: e.target.value as "TEMP" | "PERM"} : x))}><option value="TEMP">Temporary</option><option value="PERM">Permanent</option></select><label className="flex items-center gap-2 text-xs text-slate-700"><input type="checkbox" checked={item.indexInSearch} onChange={e => setStagedAttachments(items => items.map(x => x.key === item.key ? {...x, indexInSearch: e.target.checked} : x))} /> Indexed in OCR Search</label><button type="button" className="text-xs font-semibold text-red-600" onClick={() => setStagedAttachments(items => items.filter(x => x.key !== item.key))}>Remove</button></div>)}</div>}
          </section>

          <section className={`${sectionClass} flex flex-col gap-4 md:flex-row md:items-center md:justify-between`}>
            <label className="flex cursor-pointer items-start gap-3"><input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300 text-blue-700 focus:ring-blue-500" checked={approvalRequired} onChange={(e) => setApprovalRequired(e.target.checked)} /><span><span className="block text-sm font-semibold text-slate-800">Approval required</span><span className="block text-xs text-slate-500">Submit this draft to the Admin Approval Queue.</span></span></label>
            <div className="flex flex-wrap gap-2"><button type="button" className={secondaryButton} onClick={() => { resetForm(); setFormOpen(false); }}>Cancel</button><button type="submit" className={primaryButton} disabled={creating}>{creating ? "Saving draft…" : approvalRequired ? "Create and submit for approval" : "Save working draft"}</button></div>
          </section>
          </div>

          <aside className="space-y-4 xl:sticky xl:top-5">
            <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
              <div className="border-b border-slate-100 bg-slate-50 px-4 py-3">
                <h3 className="text-sm font-bold text-slate-900">Draft summary</h3>
                <p className="mt-0.5 text-xs text-slate-500">Live overview of this draft</p>
              </div>
              <div className="space-y-3 p-4">
                <div><div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Draft type</div><div className="mt-1 text-sm font-semibold text-slate-800">{draftType === "DAK_REPLY" ? "DAK reply" : draftType === "WORK_TASK" ? "Work Task draft" : "Office file correspondence"}</div></div>
                <div className="border-t border-slate-100 pt-3"><div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Section</div><div className="mt-1 text-sm text-slate-700">{masters.sections.find((item) => item.id === sectionId)?.name || "Not selected"}</div></div>
                <div className="border-t border-slate-100 pt-3"><div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Office file</div><div className="mt-1 break-words text-sm text-slate-700">{officeFiles.find((item) => item.id === officeFileId)?.file_number || "Not selected"}</div></div>
                <div className="border-t border-slate-100 pt-3"><div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Draft nature</div><div className="mt-1 text-sm text-slate-700">{masters.natures.find((item) => item.id === draftNatureId)?.name || "Not selected"}</div></div>
                <div className="grid grid-cols-2 gap-2 border-t border-slate-100 pt-3">
                  <div className="rounded-xl bg-blue-50 p-3"><div className="text-[10px] font-semibold uppercase tracking-wide text-blue-600">Recipients</div><div className="mt-1 text-xl font-bold tabular-nums text-blue-950">{stagedRecipients.length}</div></div>
                  <div className="rounded-xl bg-slate-100 p-3"><div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">Attachments</div><div className="mt-1 text-xl font-bold tabular-nums text-slate-900">{stagedAttachments.length}</div></div>
                </div>
                <div className="border-t border-slate-100 pt-3"><div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Approval route</div><div className={`mt-1 inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${approvalRequired ? "bg-amber-50 text-amber-800" : "bg-emerald-50 text-emerald-800"}`}>{approvalRequired ? "Approval required" : "Save as working draft"}</div></div>
              </div>
            </section>
            <section className="rounded-2xl border border-blue-100 bg-blue-50/70 p-4">
              <div className="flex items-center gap-2 text-sm font-bold text-blue-950"><span className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-100">i</span>Before submitting</div>
              <ul className="mt-3 space-y-2 text-xs leading-5 text-blue-900">
                <li>• Confirm the selected Office File belongs to the chosen section.</li>
                <li>• Check the DAK or Work Task source when applicable.</li>
                <li>• Verify recipient names and To / CC / BCC roles.</li>
                <li>• Review the complete correspondence and attachments.</li>
              </ul>
            </section>
            <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs leading-5 text-slate-500"><span className="font-semibold text-slate-700">Workflow protection:</span> Existing draft creation, recipient persistence, attachment handling and Admin Approval calls are unchanged.</div>
          </aside>
        </form>
      )}

      {view === "drafts" && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 md:flex-row md:items-center md:justify-between">
            <div><h2 className="font-semibold text-slate-900">Draft register</h2><p className="text-xs text-slate-500">{visibleDrafts.length} drafts shown · approved drafts remain here for reference</p></div>
            <div className="flex flex-col gap-2 sm:flex-row"><input className={`${inputClass} sm:w-64`} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search draft number or title…" /><select className={`${inputClass} sm:w-48`} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="ALL">All statuses</option><option value="WORKING">Working</option><option value="PENDING_APPROVAL">Pending approval</option><option value="APPROVED">Approved</option><option value="REJECTED">Rejected</option></select><button className={secondaryButton} onClick={() => void loadDrafts()}>Refresh</button></div>
          </div>
          {loading ? <div className="p-12 text-center text-sm text-slate-500">Loading drafts…</div> : visibleDrafts.length === 0 ? <div className="p-12 text-center"><div className="text-sm font-semibold text-slate-700">No drafts found</div><p className="mt-1 text-xs text-slate-500">Create a draft or adjust your search and status filters.</p></div> : <div className="overflow-x-auto"><table className="w-full min-w-[850px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">Draft number</th><th className="px-4 py-3">Title / subject</th><th className="px-4 py-3">Office file / source</th><th className="px-4 py-3">Section</th><th className="px-4 py-3">Priority</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Created</th><th className="px-4 py-3"> </th></tr></thead><tbody className="divide-y divide-slate-100">{visibleDrafts.map((draft) => <tr key={draft.id} className="transition hover:bg-slate-50"><td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-700">{draft.draft_number}</td><td className="max-w-xs px-4 py-3"><div className="font-semibold text-slate-800">{draft.draft_title}</div><div className="mt-0.5 truncate text-xs text-slate-500">{draft.subject || "No subject"}</div></td><td className="px-4 py-3 text-xs text-slate-600"><div>{draft.office_file_number || "Office file"}</div><div className="mt-0.5 text-slate-400">{draft.source_diary_number ? `DAK ${draft.source_diary_number}` : draft.work_task_number ? `Task ${draft.work_task_number}` : draft.reference_number || "—"}</div></td><td className="px-4 py-3 text-slate-600">{draft.section_name || "—"}</td><td className="px-4 py-3 text-slate-600">{draft.priority_name || "—"}</td><td className="px-4 py-3"><span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-semibold ring-1 ring-inset ${statusClass(draft.draft_status)}`}>{draft.draft_status.replaceAll("_", " ")}</span></td><td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{draft.created_at ? new Date(draft.created_at).toLocaleDateString() : "—"}</td><td className="px-4 py-3"><button className="text-xs font-semibold text-blue-700 hover:text-blue-900" onClick={() => void openDetails(draft)}>View details →</button></td></tr>)}</tbody></table></div>}
        </section>
      )}

      {view === "approval" && (
        <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="flex items-center justify-between border-b border-slate-200 p-4"><div><h2 className="font-semibold text-slate-900">Admin Approval Queue</h2><p className="text-xs text-slate-500">Review submitted content, source references and recipients before deciding.</p></div><button className={secondaryButton} onClick={() => void loadApprovalQueue()}>Refresh queue</button></div>
          {queueLoading ? <div className="p-10 text-center text-sm text-slate-500">Loading approval queue…</div> : approvalQueue.length === 0 ? <div className="p-10 text-center text-sm text-slate-500">No drafts are waiting for approval.</div> : <div className="divide-y divide-slate-100">{approvalQueue.map((draft) => <div key={draft.id} className="flex flex-col gap-3 p-4 md:flex-row md:items-center md:justify-between"><div><div className="font-semibold text-slate-900">{draft.draft_title}</div><div className="mt-1 text-xs text-slate-500">{draft.draft_number} · {draft.office_file_number || "Office file"} · {draft.section_name || "Section not set"}</div><div className="mt-1 text-xs text-slate-500">{draft.subject || "No subject"}</div></div><button className={primaryButton} onClick={() => void openDetails(draft)}>Review draft</button></div>)}</div>}
        </section>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-3 md:p-6" role="dialog" aria-modal="true" aria-label="Draft details">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 p-5"><div><div className="text-xs font-semibold uppercase tracking-wider text-blue-700">{selected.draft_number}</div><h2 className="mt-1 text-xl font-bold text-slate-900">{selected.draft_title}</h2><p className="mt-1 text-sm text-slate-500">{selected.subject || "No subject"}</p></div><button className="rounded-lg px-3 py-1 text-2xl text-slate-400 hover:bg-slate-100 hover:text-slate-700" onClick={() => setSelected(null)} aria-label="Close details">×</button></div>
            <div className="overflow-y-auto p-5">
              <div className="grid grid-cols-1 gap-3 rounded-xl bg-slate-50 p-4 text-sm md:grid-cols-3"><div><span className="text-xs text-slate-500">Status</span><div className="mt-1"><span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${statusClass(selected.draft_status)}`}>{selected.draft_status.replaceAll("_", " ")}</span></div></div><div><span className="text-xs text-slate-500">Office File</span><div className="mt-1 font-medium text-slate-800">{selected.office_file_number || "—"}</div></div><div>
                  <span className="text-xs text-slate-500">Source</span>
                  <div className="mt-1 font-medium text-slate-800">
                    {selected.source_diary_number
                      ? `DAK ${selected.source_diary_number}`
                      : selected.work_task_number
                        ? `Work Task ${selected.work_task_number}`
                        : selected.reference_number || "Office File"}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {selected.office_file_id && (
                      <button
                        type="button"
                        className="text-xs font-semibold text-blue-700 hover:underline"
                        onClick={() => onOpenSource("OFFICE_FILE", selected.office_file_id!)}
                      >
                        Open Office File
                      </button>
                    )}
                    {selected.source_receipt_id && (
                      <button
                        type="button"
                        className="text-xs font-semibold text-blue-700 hover:underline"
                        onClick={() => onOpenSource("DAK", selected.source_receipt_id!)}
                      >
                        Open DAK
                      </button>
                    )}
                    {selected.linked_work_task_id && (
                      <button
                        type="button"
                        className="text-xs font-semibold text-blue-700 hover:underline"
                        onClick={() => onOpenSource("WORK_TASK", selected.linked_work_task_id!)}
                      >
                        Open Work Task
                      </button>
                    )}
                  </div>
                </div><div><span className="text-xs text-slate-500">Section</span><div className="mt-1 font-medium text-slate-800">{selected.section_name || "—"}</div></div><div><span className="text-xs text-slate-500">Classification</span><div className="mt-1 font-medium text-slate-800">{selected.category_name || "—"} / {selected.subcategory_name || "—"}</div></div><div><span className="text-xs text-slate-500">Draft Nature / Priority</span><div className="mt-1 font-medium text-slate-800">{selected.draft_nature || "—"} / {selected.priority_name || "—"}</div></div></div>
              <div className="mt-5"><h3 className="mb-2 text-sm font-semibold text-slate-900">Draft content · Version {selected.current_version?.version_number || selected.versions?.[0]?.version_number || "—"}</h3>{(editingReview || editingRejected) ? <div className="space-y-3"><div><label className={labelClass}>Draft title *</label><input className={inputClass} value={editTitle} onChange={(e) => setEditTitle(e.target.value)} /></div><div><label className={labelClass}>Subject</label><input className={inputClass} value={editSubject} onChange={(e) => setEditSubject(e.target.value)} /></div><div><label className={labelClass}>Draft content *</label><textarea className={`${inputClass} min-h-[280px] leading-7`} value={editContent} onChange={(e) => setEditContent(e.target.value)} /></div>{editingRejected && <div className="rounded-lg border border-slate-200 p-3"><div className="mb-2 text-xs font-semibold text-slate-700">Add attachments to this corrected version</div><input type="file" multiple className="block w-full text-xs" onChange={(e) => { const added = (Array.from(e.currentTarget.files || []) as File[]).map(file => ({ key: `${file.name}-${file.size}-${file.lastModified}-${Math.random()}`, file, retentionType: "TEMP" as const, indexInSearch: true })); setStagedAttachments(items => [...items, ...added]); e.currentTarget.value = ""; }} />{stagedAttachments.map(item => <div key={item.key} className="mt-2 flex flex-wrap items-center gap-2 text-xs"><span className="min-w-0 flex-1">{item.file.name}</span><select className="rounded border p-1" value={item.retentionType} onChange={e => setStagedAttachments(items => items.map(x => x.key === item.key ? {...x, retentionType: e.target.value as "TEMP" | "PERM"} : x))}><option value="TEMP">Temporary</option><option value="PERM">Permanent</option></select><label className="flex items-center gap-1"><input type="checkbox" checked={item.indexInSearch} onChange={e => setStagedAttachments(items => items.map(x => x.key === item.key ? {...x, indexInSearch: e.target.checked} : x))}/>Indexed</label><button type="button" className="text-red-600" onClick={() => setStagedAttachments(items => items.filter(x => x.key !== item.key))}>Remove</button></div>)}</div>}<div className="flex justify-end gap-2"><button className={secondaryButton} disabled={reviewBusy} onClick={() => { setEditingReview(false); setEditingRejected(false); setStagedAttachments([]); }}>Cancel edit</button><button className={primaryButton} disabled={reviewBusy} onClick={() => void (editingRejected ? saveRejectedRevision(selected) : saveAdminRevision(selected))}>{reviewBusy ? "Saving…" : editingRejected ? "Save corrected version" : "Save new version"}</button></div></div> : <div className="min-h-40 whitespace-pre-wrap rounded-xl border border-slate-200 bg-white p-4 text-sm leading-7 text-slate-800">{selected.current_version?.draft_content || selected.current_version?.content_plain_text || selected.versions?.[0]?.draft_content || "Draft content is not available in this response."}</div>}</div>
              <div className="mt-5"><h3 className="mb-2 text-sm font-semibold text-slate-900">Supporting attachments ({selected.attachments?.length || 0})</h3>{selected.attachments?.length ? <div className="space-y-2">{selected.attachments.map(a => <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white p-3 text-xs"><div className="min-w-0"><div className="font-semibold text-slate-800">{a.filename}</div><div className="mt-1 text-slate-500">{a.retention_type === "PERM" ? "Permanent" : "Temporary"} · {a.index_in_search ? "Indexed after approval" : "Not indexed"} · OCR: {a.ocr_status || "Pending"}</div></div><div className="flex items-center gap-2"><span className="rounded-full bg-slate-100 px-2 py-1 text-slate-600">{a.mime_type || "File"}</span><button type="button" className="font-semibold text-blue-700 hover:underline" onClick={() => void previewDraftAttachment(a.asset_id, a.filename, a.mime_type)}>View</button><button type="button" className="font-semibold text-blue-700 hover:underline" onClick={() => void downloadDraftAttachment(a.asset_id, a.filename)}>Download</button></div></div>)}</div> : <p className="text-xs text-slate-500">No supporting attachments on this version.</p>}</div>
              <div className="mt-5"><h3 className="mb-2 text-sm font-semibold text-slate-900">Pertains To ({editingRejected ? stagedRecipients.length : selected.recipients?.length || 0})</h3>
                {editingRejected ? <div className="space-y-3 rounded-xl border border-blue-200 bg-blue-50/40 p-3">
                  <div>
                    <label className="text-xs font-semibold text-slate-600">Find organization post / office<input className={`${inputClass} mt-1`} value={postQuery} onChange={e => void searchOrganizationPosts(e.target.value)} placeholder="Search post name, code, designation or department" /></label>
                    {postSearchBusy && <p className="mt-1 text-xs text-slate-500">Searching posts…</p>}
                    {postOptions.length > 0 && <div className="mt-2 max-h-32 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">{postOptions.map(p => <label key={p.id} className="flex items-center gap-2 p-1.5 text-xs"><input type="checkbox" checked={stagedRecipients.some(r => r.postId === p.id)} onChange={e => togglePostRecipient(p, e.target.checked)} /><span>{p.post_name} · {p.post_code} · {p.department_name || ""}</span></label>)}</div>}
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <label className="text-xs font-semibold text-slate-600">Contact directory<select className={`${inputClass} mt-1`} value={contactScope} onChange={e => { setContactScope(e.target.value as "INTERNAL" | "EXTERNAL"); setContactQuery(""); setContactOptions([]); }}><option value="INTERNAL">Internal contacts</option><option value="EXTERNAL">External contacts</option></select></label>
                    <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Find contacts<input className={`${inputClass} mt-1`} value={contactQuery} onChange={e => void searchContacts(e.target.value)} placeholder="Search name, designation or organisation" /></label>
                  </div>
                  {contactSearchBusy && <p className="text-xs text-slate-500">Searching…</p>}
                  {contactOptions.length > 0 && <div className="max-h-40 space-y-1 overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">{contactOptions.map(c => <label key={c.id} className="flex items-center gap-2 p-1.5 text-xs"><input type="checkbox" checked={stagedRecipients.some(r => r.contactId === c.id)} onChange={e => toggleContactRecipient(c, e.target.checked)} /><span>{c.contact_name} · {c.designation || c.contact_rank || ""} · {c.organization || c.organization_name || ""}</span></label>)}</div>}
                  <div className="space-y-2">{stagedRecipients.map(r => <div key={r.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-200 bg-white p-2 text-xs"><span className="min-w-0 flex-1 font-medium">{r.name} {r.designation ? `· ${r.designation}` : ""}</span><select className="rounded border border-slate-300 bg-white p-1" value={r.role} onChange={e => setStagedRecipients(items => items.map(x => x.key === r.key ? {...x, role:e.target.value} : x))}><option value="TO">To</option><option value="CC">CC</option><option value="BCC">BCC</option></select><button type="button" className="font-semibold text-red-600" onClick={() => setStagedRecipients(items => items.filter(x => x.key !== r.key))}>Remove</button></div>)}</div>
                </div> : selected.recipients?.length ? <div className="flex flex-wrap gap-2">{selected.recipients.map((r) => <span key={r.id} className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-700">{r.recipient_name_snapshot}{r.designation_snapshot ? ` · ${r.designation_snapshot}` : ""}{r.recipient_role ? ` · ${r.recipient_role}` : ""}</span>)}</div> : <p className="text-xs text-slate-500">No recipients recorded.</p>}
              </div>
              {approvalHistory.length > 0 && <div className="mt-5"><h3 className="mb-2 text-sm font-semibold text-slate-900">Approval history and correction instructions</h3><div className="space-y-2">{approvalHistory.map((item) => <div key={item.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"><div className="flex flex-wrap items-center justify-between gap-2"><span className="font-semibold text-slate-800">Step {item.approval_sequence} · {item.approval_status.replaceAll("_", " ")}</span><span className="text-slate-500">{item.approver_user_name || item.approver_post_name || "Approver"}{item.decided_at ? ` · ${new Date(item.decided_at).toLocaleString()}` : ""}</span></div>{item.decision_remarks && <p className="mt-2 whitespace-pre-wrap text-slate-700"><span className="font-semibold">Correction instructions / remarks: </span>{item.decision_remarks}</p>}</div>)}</div></div>}
              <div className="mt-5"><h3 className="mb-2 text-sm font-semibold text-slate-900">Version history</h3><div className="space-y-2">{selected.versions?.map((v) => <div key={v.id} className="flex flex-wrap items-center justify-between rounded-lg border border-slate-200 px-3 py-2 text-xs"><span className="font-semibold text-slate-700">Version {v.version_number}</span><span className="text-slate-500">{v.version_status.replaceAll("_", " ")}</span><span className="text-slate-400">{v.created_at ? new Date(v.created_at).toLocaleString() : ""}</span></div>) || <p className="text-xs text-slate-500">No version history returned.</p>}</div></div>
              {view === "drafts" && selected.draft_status === "REJECTED" && !editingRejected && <div className="mt-6 rounded-xl border border-rose-200 bg-rose-50 p-4"><h3 className="text-sm font-semibold text-rose-950">Draft returned for correction</h3><p className="mt-1 text-xs text-rose-800">Review the correction instructions above, edit the correspondence, and save a new version. The previous rejected version remains in history.</p><div className="mt-3 flex justify-end"><button className={primaryButton} onClick={() => { setEditTitle(selected.draft_title || ""); setEditSubject(selected.subject || ""); setEditContent(selected.current_version?.draft_content || selected.current_version?.content_plain_text || selected.versions?.[0]?.draft_content || ""); setStagedRecipients((selected.recipients || []).filter(r => !!r.contact_id || !!r.post_id).map(r => ({ key: `existing-${r.id}`, recipientId: r.id, contactId: r.contact_id || undefined, postId: r.post_id || undefined, name: r.recipient_name_snapshot, designation: r.designation_snapshot || "", office: r.address_snapshot || "", role: (r.recipient_role || "TO").toUpperCase(), kind: r.post_id ? "POST" : r.contact_identity_scope === "INTERNAL" ? "INTERNAL_CONTACT" : "EXTERNAL_CONTACT", email: r.contact_email || "", phone: r.contact_phone || "" }))); setPostQuery(""); setPostOptions([]); setContactQuery(""); setContactOptions([]); setEditingRejected(true); }}>Edit Draft</button></div></div>}
              {view === "approval" && selected.draft_status === "PENDING_APPROVAL" && !editingReview && !editingRejected && <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4"><h3 className="text-sm font-semibold text-amber-950">Admin decision</h3><label className={`${labelClass} mt-3`}>Rejection reason (required to reject)</label><textarea className={`${inputClass} min-h-20`} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Explain what needs correction…" /><div className="mt-3 flex flex-wrap justify-end gap-2"><button className={secondaryButton} disabled={reviewBusy} onClick={() => { setEditingReview(true); setEditTitle(selected.draft_title); setEditSubject(selected.subject || ""); setEditContent(selected.current_version?.draft_content || selected.current_version?.content_plain_text || selected.versions?.[0]?.draft_content || ""); }}>Edit and create revision</button><button className={secondaryButton} disabled={reviewBusy} onClick={() => void rejectDraft(selected)}>Reject draft</button><button className={primaryButton} disabled={reviewBusy} onClick={() => void approveDraft(selected)}>{reviewBusy ? "Processing…" : "Approve current version"}</button></div></div>}
            </div>
          </div>
        </div>
      )}

      {attachmentPreview && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/75 p-3 md:p-6" role="dialog" aria-modal="true" aria-label={`Preview ${attachmentPreview.name}`}>
          <section className="flex h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 p-4">
              <div className="min-w-0"><h2 className="truncate text-sm font-semibold text-slate-900">{attachmentPreview.name}</h2><p className="text-xs text-slate-500">{attachmentPreview.mime}</p></div>
              <button type="button" className={secondaryButton} onClick={closeAttachmentPreview}>Close</button>
            </div>
            <div className="min-h-0 flex-1 overflow-auto bg-slate-100">
              {attachmentPreview.mime.startsWith("image/") ? <img src={attachmentPreview.url} alt={attachmentPreview.name} className="mx-auto max-h-full max-w-full object-contain" /> : attachmentPreview.mime.toLowerCase().includes("pdf") ? <iframe title={attachmentPreview.name} src={attachmentPreview.url} className="h-full min-h-[70vh] w-full border-0" /> : <div className="p-8 text-center text-sm text-slate-600">Inline preview is not available for this file type. Close this window and use Download.</div>}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
