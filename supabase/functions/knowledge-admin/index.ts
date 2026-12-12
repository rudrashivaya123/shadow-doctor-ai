import { createClient } from "npm:@supabase/supabase-js@2";
import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { z } from "npm:zod@3.23.8";

const BUCKET = "medical-knowledge";
const UUID_PATTERN = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const STORAGE_PATH = new RegExp(`^(pending/${UUID_PATTERN}\\.pdf|documents/${UUID_PATTERN}/${UUID_PATTERN}\\.pdf)$`, "i");
const SPECIALTIES = [
  "general-medicine", "cardiology", "neurology", "dermatology", "orthopaedics",
  "gynaecology", "paediatrics", "radiology", "pharmacology", "general-surgery", "ent", "dentistry",
] as const;

const noUnsafeText = (value: string) =>
  !/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)
  && !/<script\b|<\/script>|javascript:|data:text\/html/i.test(value);
const text = (max: number, min = 0) => z.string().trim().min(min).max(max).refine(noUnsafeText, "Contains disallowed content");
const optionalHttpsUrl = z.union([
  z.string().trim().max(2048).url().refine((value) => {
    try { return new URL(value).protocol === "https:"; } catch { return false; }
  }, "Use a secure HTTPS link"),
  z.literal(""),
  z.null(),
]).optional();
const isCalendarDate = (value: string) => {
  try { return new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value; }
  catch { return false; }
};
const optionalDate = z.union([
  z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine(isCalendarDate, "Invalid date"),
  z.literal(""),
  z.null(),
]).optional();

const bodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("list") }).strict(),
  z.object({ action: z.literal("create_upload_url"), document_id: z.string().uuid().optional() }).strict(),
  z.object({
    action: z.literal("create_source"),
    name: text(200, 3),
    publisher: text(200),
    source_url: optionalHttpsUrl,
    license_information: text(3000, 3),
    specialty_id: z.enum(SPECIALTIES).nullable().optional(),
    provenance_notes: text(3000).optional().default(""),
  }).strict(),
  z.object({
    action: z.literal("review_source"),
    source_id: z.string().uuid(),
    decision: z.enum(["approved", "rejected"]),
    review_notes: text(2000).optional().default(""),
  }).strict(),
  z.object({
    action: z.literal("create_document"),
    source_id: z.string().uuid(),
    title: text(240, 3),
    document_type: z.enum(["clinical_guideline", "research", "drug_reference", "verified_case"]),
    author_publisher: text(240).optional().default(""),
    specialty_id: z.enum(SPECIALTIES),
    publication_date: optionalDate,
    source_url: optionalHttpsUrl,
    license_information: text(3000, 3),
    review_due_date: optionalDate,
    expires_at: optionalDate,
    version_label: text(40, 1),
    storage_path: z.string().regex(STORAGE_PATH),
  }).strict(),
  z.object({
    action: z.literal("add_version"),
    document_id: z.string().uuid(),
    version_label: text(40, 1),
    storage_path: z.string().regex(STORAGE_PATH),
  }).strict(),
  z.object({
    action: z.literal("review_version"),
    version_id: z.string().uuid(),
    decision: z.enum(["approved", "rejected"]),
    review_notes: text(2000).optional().default(""),
  }).strict(),
  z.object({ action: z.literal("discard_upload"), storage_path: z.string().regex(STORAGE_PATH) }).strict(),
]);

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

async function writeAudit(
  client: ReturnType<typeof createClient>,
  actorId: string,
  action: string,
  entityType: string,
  entityId: string | null,
  details: Record<string, unknown> = {},
) {
  const { error } = await client.from("knowledge_audit_logs").insert({
    actor_id: actorId,
    action,
    entity_type: entityType,
    entity_id: entityId,
    details,
  });
  if (error) console.error("Knowledge audit event could not be recorded:", error.code);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return json({ error: "Unauthorized" }, 401);

    const projectUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!projectUrl || !anonKey || !serviceRoleKey) return json({ error: "Knowledge Centre unavailable" }, 500);

    const userClient = createClient(projectUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await userClient.auth.getUser();
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    const { data: isAdmin, error: roleError } = await userClient.rpc("has_role", {
      _user_id: user.id,
      _role: "admin",
    });
    if (roleError) {
      console.error("Knowledge role check failed:", roleError.code);
      return json({ error: "Could not verify administrator access" }, 500);
    }
    if (!isAdmin) return json({ error: "Administrator access required" }, 403);

    let raw: unknown;
    try { raw = await req.json(); }
    catch { return json({ error: "Request body must be valid JSON" }, 400); }
    const parsed = bodySchema.safeParse(raw);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return json({ error: `${issue?.path.join(".") || "input"}: ${issue?.message || "Invalid input"}` }, 400);
    }

    const input = parsed.data;
    const admin = createClient(projectUrl, serviceRoleKey);

    if (input.action === "list") {
      const [specialties, sources, documents, versions, jobs] = await Promise.all([
        admin.from("medical_specialties").select("specialty_id,name,sort_order,is_active").order("sort_order").limit(50),
        admin.from("medical_sources").select("*").order("created_at", { ascending: false }).limit(300),
        admin.from("medical_documents").select("*").order("created_at", { ascending: false }).limit(300),
        admin.from("medical_document_versions").select("*").order("uploaded_at", { ascending: false }).limit(1000),
        admin.from("document_processing_jobs").select("id,status,job_type,created_at,error_code").order("created_at", { ascending: false }).limit(100),
      ]);
      const failure = [specialties, sources, documents, versions, jobs].find((result) => result.error);
      if (failure?.error) {
        console.error("Knowledge list query failed:", failure.error.code);
        return json({ error: "Could not load Knowledge Centre records" }, 500);
      }
      return json({
        specialties: specialties.data || [],
        sources: sources.data || [],
        documents: documents.data || [],
        versions: versions.data || [],
        jobs: jobs.data || [],
      });
    }

    if (input.action === "create_upload_url") {
      if (input.document_id) {
        const { data: document, error } = await admin.from("medical_documents")
          .select("id,source_id").eq("id", input.document_id).maybeSingle();
        if (error || !document) return json({ error: "Document not found" }, 404);
        if (document.source_id) {
          const { data: source } = await admin.from("medical_sources")
            .select("review_status").eq("id", document.source_id).maybeSingle();
          if (source?.review_status === "rejected") return json({ error: "A rejected source cannot receive new versions" }, 409);
        }
      }
      const path = input.document_id
        ? `documents/${input.document_id}/${crypto.randomUUID()}.pdf`
        : `pending/${crypto.randomUUID()}.pdf`;
      const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path, { upsert: false });
      if (error || !data?.token) {
        console.error("Knowledge upload URL creation failed:", error?.name || "unknown");
        return json({ error: "Could not prepare a secure PDF upload" }, 500);
      }
      return json({ path: data.path, token: data.token });
    }

    if (input.action === "create_source") {
      const { data, error } = await admin.from("medical_sources").insert({
        name: input.name,
        publisher: input.publisher,
        source_url: input.source_url || null,
        license_information: input.license_information,
        specialty_id: input.specialty_id || null,
        provenance_notes: input.provenance_notes,
        created_by: user.id,
      }).select("*").single();
      if (error || !data) {
        console.error("Knowledge source creation failed:", error?.code || "unknown");
        return json({ error: "Could not save this source" }, 500);
      }
      await writeAudit(admin, user.id, "source_created", "medical_sources", data.id);
      return json({ source: data }, 201);
    }

    if (input.action === "review_source") {
      const { data, error } = await admin.from("medical_sources").update({
        review_status: input.decision,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
        review_notes: input.review_notes,
        updated_at: new Date().toISOString(),
      }).eq("id", input.source_id).eq("review_status", "pending").select("id,review_status").maybeSingle();
      if (error || !data) return json({ error: "This source is no longer pending review" }, 409);
      await writeAudit(admin, user.id, `source_${input.decision}`, "medical_sources", data.id);
      return json({ source: data });
    }

    if (input.action === "create_document") {
      if (!input.storage_path.startsWith("pending/")) return json({ error: "Invalid upload path" }, 400);
      const { data: source, error: sourceError } = await admin.from("medical_sources")
        .select("id,review_status").eq("id", input.source_id).maybeSingle();
      if (sourceError || !source || source.review_status === "rejected") {
        return json({ error: "Select an available, non-rejected source" }, 400);
      }
      const { data: fileInfo, error: fileError } = await admin.storage.from(BUCKET).info(input.storage_path);
      if (fileError || !fileInfo) return json({ error: "The uploaded PDF could not be found" }, 400);
      if (fileInfo.metadata?.mimetype && fileInfo.metadata.mimetype !== "application/pdf") {
        await admin.storage.from(BUCKET).remove([input.storage_path]);
        return json({ error: "Only PDF files are accepted" }, 400);
      }
      const { data: document, error: documentError } = await admin.from("medical_documents").insert({
        source_id: input.source_id,
        title: input.title,
        document_type: input.document_type,
        author_publisher: input.author_publisher,
        specialty_id: input.specialty_id,
        publication_date: input.publication_date || null,
        source_url: input.source_url || null,
        license_information: input.license_information,
        review_due_date: input.review_due_date || null,
        expires_at: input.expires_at || null,
        created_by: user.id,
      }).select("id").single();
      if (documentError || !document) {
        await admin.storage.from(BUCKET).remove([input.storage_path]);
        console.error("Knowledge document creation failed:", documentError?.code || "unknown");
        return json({ error: "Could not save document details" }, 500);
      }
      const { data: version, error: versionError } = await admin.from("medical_document_versions").insert({
        document_id: document.id,
        version_label: input.version_label,
        storage_path: input.storage_path,
        uploaded_by: user.id,
      }).select("*").single();
      if (versionError || !version) {
        await admin.from("medical_documents").delete().eq("id", document.id);
        await admin.storage.from(BUCKET).remove([input.storage_path]);
        console.error("Knowledge version creation failed:", versionError?.code || "unknown");
        return json({ error: "Could not save the document version" }, 500);
      }
      await writeAudit(admin, user.id, "document_uploaded", "medical_documents", document.id, { version_id: version.id });
      return json({ document_id: document.id, version }, 201);
    }

    if (input.action === "add_version") {
      if (!input.storage_path.startsWith(`documents/${input.document_id}/`)) return json({ error: "Invalid upload path" }, 400);
      const { data: document, error: documentError } = await admin.from("medical_documents")
        .select("id,source_id").eq("id", input.document_id).maybeSingle();
      if (documentError || !document) return json({ error: "Document not found" }, 404);
      if (document.source_id) {
        const { data: source } = await admin.from("medical_sources").select("review_status")
          .eq("id", document.source_id).maybeSingle();
        if (source?.review_status === "rejected") return json({ error: "A rejected source cannot receive new versions" }, 409);
      }
      const { data: fileInfo, error: fileError } = await admin.storage.from(BUCKET).info(input.storage_path);
      if (fileError || !fileInfo) return json({ error: "The uploaded PDF could not be found" }, 400);
      if (fileInfo.metadata?.mimetype && fileInfo.metadata.mimetype !== "application/pdf") {
        await admin.storage.from(BUCKET).remove([input.storage_path]);
        return json({ error: "Only PDF files are accepted" }, 400);
      }
      const { data: version, error } = await admin.from("medical_document_versions").insert({
        document_id: input.document_id,
        version_label: input.version_label,
        storage_path: input.storage_path,
        uploaded_by: user.id,
      }).select("*").single();
      if (error || !version) {
        await admin.storage.from(BUCKET).remove([input.storage_path]);
        return json({ error: "Could not save this document version" }, 409);
      }
      await writeAudit(admin, user.id, "document_version_uploaded", "medical_documents", input.document_id, { version_id: version.id });
      return json({ version }, 201);
    }

    if (input.action === "review_version") {
      const { data: version, error: versionError } = await admin.from("medical_document_versions")
        .select("id,document_id").eq("id", input.version_id).maybeSingle();
      if (versionError || !version) return json({ error: "Document version not found" }, 404);
      if (input.decision === "approved") {
        const { data: document } = await admin.from("medical_documents")
          .select("id,source_id,expires_at").eq("id", version.document_id).maybeSingle();
        if (!document?.source_id) return json({ error: "Approve the linked source before approving this document" }, 409);
        const { data: source } = await admin.from("medical_sources")
          .select("review_status").eq("id", document.source_id).maybeSingle();
        if (source?.review_status !== "approved") return json({ error: "Approve the linked source before approving this document" }, 409);
        if (document.expires_at && document.expires_at < new Date().toISOString().slice(0, 10)) {
          return json({ error: "An expired document cannot be approved" }, 409);
        }
      }
      const { data, error } = await admin.from("medical_document_versions").update({
        review_status: input.decision,
        reviewed_by: user.id,
        reviewed_at: new Date().toISOString(),
        review_notes: input.review_notes,
      }).eq("id", input.version_id).eq("review_status", "pending").select("id,document_id,review_status").maybeSingle();
      if (error || !data) return json({ error: "This document version is no longer pending review" }, 409);
      await writeAudit(admin, user.id, `document_version_${input.decision}`, "medical_document_versions", data.id);
      return json({ version: data });
    }

    if (input.action === "discard_upload") {
      const { data: version, error } = await admin.from("medical_document_versions")
        .select("id").eq("storage_path", input.storage_path).maybeSingle();
      if (error) return json({ error: "Could not verify upload status" }, 500);
      if (version) return json({ error: "A registered version cannot be discarded" }, 409);
      const { error: removeError } = await admin.storage.from(BUCKET).remove([input.storage_path]);
      if (removeError) return json({ error: "Could not remove the unregistered upload" }, 500);
      return json({ success: true });
    }

    return json({ error: "Unsupported action" }, 400);
  } catch (error) {
    console.error("Knowledge admin request failed:", error instanceof Error ? error.name : "unknown");
    return json({ error: "Knowledge Centre request could not be completed" }, 500);
  }
});