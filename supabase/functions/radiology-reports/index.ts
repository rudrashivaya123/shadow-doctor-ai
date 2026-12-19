import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@2.49.4";
import { GatewayError, streamResponse } from "npm:@lovable.dev/ai-gateway";
import type {} from "../_shared/ai-gateway/models.d.ts";
import {
  buildRadiologyPrompt,
  radiologyActionSchema,
  RADIOLOGY_FINAL_SYSTEM_PROMPT,
  RADIOLOGY_SYSTEM_PROMPT,
  REPORT_JSON_SCHEMA,
  reportDataSchema,
  TEMPLATE_SECTIONS,
} from "./report-contract.ts";

const BUCKET = "radiology-images";
const MODEL = "openai/gpt-6-astra";
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_STUDY_IMAGES = 2_000;
const ANALYSIS_BATCH_SIZE = 5;
const ANALYSIS_LEASE_MS = 10 * 60_000;
const RATE_WINDOW_MS = 60_000;
const RATE_MAX = 60;
const generationLimits = new Map<string, { count: number; resetAt: number }>();

type AdminClient = SupabaseClient;
type ReportRow = Record<string, unknown> & {
  id: string;
  user_id: string;
  template_id: string;
  patient_id: string | null;
  analysis_state: "idle" | "processing" | "paused" | "failed" | "completed";
  analysis_total_images: number;
  analysis_completed_images: number;
  analysis_pause_reason: string;
  analysis_resume_after: string | null;
};
type ImageRow = Record<string, unknown> & {
  id: string;
  original_name: string;
  mime_type: string;
  storage_path: string;
  rendered_storage_path: string | null;
  analysis_note: string;
};
type VerifiedImage = { id: string; blob: Blob; mime: string; note: string };
type VisionContent = Array<{ type: "input_text"; text: string } | { type: "input_image"; image_url: string; detail: "high" }>;

function response(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

async function authenticate(req: Request) {
  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return null;
  const client = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: authorization } },
  });
  const { data: { user }, error } = await client.auth.getUser();
  return error || !user ? null : user;
}

async function subscriptionAllowed(admin: AdminClient, userId: string) {
  const { data, error } = await admin.from("subscriptions").select("plan_status, subscription_end_date").eq("user_id", userId).maybeSingle();
  if (error || !data) return false;
  if (data.plan_status === "active") return true;
  const expired = new Date(data.subscription_end_date).getTime() <= Date.now();
  if (expired && data.plan_status === "trial") {
    await admin.from("subscriptions").update({ plan_status: "expired", updated_at: new Date().toISOString() }).eq("user_id", userId).eq("plan_status", "trial");
  }
  return !expired;
}

function generationRateAllowed(userId: string) {
  const now = Date.now();
  const current = generationLimits.get(userId);
  if (!current || current.resetAt <= now) {
    generationLimits.set(userId, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return true;
  }
  if (current.count >= RATE_MAX) return false;
  current.count += 1;
  return true;
}

async function ownedReport(admin: AdminClient, reportId: string, userId: string): Promise<ReportRow | null> {
  const { data, error } = await admin.from("radiology_reports").select("*").eq("id", reportId).eq("user_id", userId).maybeSingle();
  if (error) throw new Error("Could not read the radiology report.");
  return data as ReportRow | null;
}

async function createVersion(admin: AdminClient, report: ReportRow, data: unknown, source: "ai" | "doctor" | "approval") {
  const { data: latest } = await admin.from("radiology_report_versions").select("version_number").eq("report_id", report.id).order("version_number", { ascending: false }).limit(1).maybeSingle();
  const { error } = await admin.from("radiology_report_versions").insert({
    report_id: report.id,
    user_id: report.user_id,
    version_number: (latest?.version_number ?? 0) + 1,
    source,
    report_data: data,
  });
  if (error) throw new Error("Could not save the report version.");
}

async function readAllImages(admin: AdminClient, reportId: string): Promise<ImageRow[]> {
  const images: ImageRow[] = [];
  for (let offset = 0; ; ) {
    const { data, error } = await admin.from("radiology_report_images").select("*").eq("report_id", reportId).order("sort_order").order("id").range(offset, offset + 99);
    if (error) throw new Error("Could not load every study image.");
    if (!data?.length) break;
    images.push(...data as ImageRow[]);
    offset += data.length;
  }
  return images;
}

async function reportBundle(admin: AdminClient, report: ReportRow) {
  const [images, { data: versions, error: versionsError }] = await Promise.all([
    readAllImages(admin, report.id),
    admin.from("radiology_report_versions").select("id, report_id, version_number, source, report_data, created_at").eq("report_id", report.id).order("version_number", { ascending: false }),
  ]);
  if (versionsError) throw new Error("Could not load report history.");
  const imagesWithUrls = await Promise.all((images ?? []).map(async (image) => {
    const path = image.rendered_storage_path || image.storage_path;
    const { data } = await admin.storage.from(BUCKET).createSignedUrl(path, 3600);
    return { ...image, preview_url: data?.signedUrl };
  }));
  let patientName: string | undefined;
  if (report.patient_id) {
    const { data: patient } = await admin.from("patients").select("name").eq("id", report.patient_id).eq("user_id", report.user_id).maybeSingle();
    patientName = patient?.name;
  }
  return { report: { ...report, patient_name: patientName }, images: imagesWithUrls, versions: versions ?? [] };
}

function normaliseDoctorData(report: ReportRow, input: unknown) {
  const parsed = reportDataSchema.safeParse(input);
  if (!parsed.success) throw new Error("The report contains missing or invalid structured fields.");
  const data = parsed.data;
  const requiredSections = TEMPLATE_SECTIONS[report.template_id] ?? TEMPLATE_SECTIONS.other;
  const findings = requiredSections.map((section) => {
    const existing = data.findings.find((finding) => finding.section.toLowerCase() === section.toLowerCase());
    return existing ?? { section, observations: "Not assessable from the supplied image(s).", interpretation: "No interpretation can be made for this section." };
  });
  return {
    ...data,
    findings,
    clinical_indication: String(report.clinical_indication || "Not provided"),
    comparison: String(report.comparison || "No previous study provided for comparison"),
    specialist_review_required: true as const,
  };
}

async function validateStoredImage(admin: AdminClient, path: string, kind: "dicom" | "image") {
  const { data: blob, error } = await admin.storage.from(BUCKET).download(path);
  if (error || !blob || blob.size === 0 || blob.size > MAX_FILE_BYTES) throw new Error("An uploaded image is missing, empty or too large.");
  const bytes = new Uint8Array(await blob.slice(0, 132).arrayBuffer());
  if (kind === "dicom") {
    if (bytes.length < 132 || String.fromCharCode(...bytes.slice(128, 132)) !== "DICM") throw new Error("An uploaded DICOM file is invalid.");
  } else {
    const png = [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const webp = String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
    if (!png && !jpeg && !webp) throw new Error("An uploaded image has an invalid file signature.");
  }
  return blob;
}

async function verifiedImages(admin: AdminClient, images: ImageRow[]): Promise<VerifiedImage[]> {
  if (!images.length || images.length > ANALYSIS_BATCH_SIZE) throw new Error("Each AI analysis batch requires between one and five images.");
  return await Promise.all(images.map(async (image) => {
    const originalBlob = await validateStoredImage(admin, image.storage_path, image.mime_type === "application/dicom" ? "dicom" : "image");
    const analysisPath = image.rendered_storage_path || image.storage_path;
    const blob = image.rendered_storage_path ? await validateStoredImage(admin, analysisPath, "image") : originalBlob;
    await admin.from("radiology_report_images").update({ upload_status: "ready", size_bytes: originalBlob.size }).eq("id", image.id);
    return {
      id: image.id,
      blob,
      mime: image.rendered_storage_path ? "image/png" : image.mime_type,
      note: image.analysis_note || (image.rendered_storage_path ? `${image.original_name}: DICOM first frame only` : image.original_name),
    };
  }));
}

function bytesToBase64(bytes: Uint8Array) {
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, Math.min(offset + 0x8000, bytes.length)));
  }
  return btoa(binary);
}

async function requestStructuredReport(instructions: string, content: VisionContent, effort: "high" | "medium" = "high"): Promise<unknown> {
  const stream = await streamResponse({
    model: MODEL,
    instructions,
    input: [{ role: "user", content }],
    reasoning: { effort },
    text: { format: { type: "json_schema", name: "radiology_report", schema: REPORT_JSON_SCHEMA, strict: true } },
  });
  let output = "";
  let refusal = "";
  let incomplete = "";
  for await (const event of stream) {
    if (event.type === "response.output_text.delta") output += event.delta;
    if (event.type === "response.refusal.delta") refusal += event.delta;
    if (event.type === "response.incomplete") incomplete = event.response.incomplete_details?.reason ?? "incomplete";
  }
  if (refusal) throw new Error(`The AI could not produce this report: ${refusal}`);
  if (incomplete || !output) throw new Error("The AI returned an incomplete report. No report was saved.");
  try { return JSON.parse(output); } catch { throw new Error("The AI returned an unreadable report. No report was saved."); }
}

async function generateBatchWithAi(report: ReportRow, images: VerifiedImage[], batchIndex: number, batchTotal: number) {
  const content: VisionContent = [{
    type: "input_text",
    text: buildRadiologyPrompt({
      ...report,
      image_count: images.length,
      total_images: report.analysis_total_images,
      batch_index: batchIndex,
      batch_total: batchTotal,
      dicom_notes: images.filter((image) => image.note.includes("DICOM")).map((image) => image.note).join("; "),
    }),
  }];
  for (const image of images) {
    const bytes = new Uint8Array(await image.blob.arrayBuffer());
    content.push({ type: "input_image", image_url: `data:${image.mime};base64,${bytesToBase64(bytes)}`, detail: "high" });
  }
  const parsed = await requestStructuredReport(RADIOLOGY_SYSTEM_PROMPT, content);
  return normaliseDoctorData(report, parsed);
}

async function generateFinalWithAi(report: ReportRow, batches: { batch_index: number; report_data: unknown }[]) {
  const sections = TEMPLATE_SECTIONS[report.template_id] ?? TEMPLATE_SECTIONS.other;
  const language = report.language === "hi" ? "Hindi" : "English";
  const detail = report.detail_level === "detailed" ? "detailed but still structured and clinically concise" : "concise";
  const evidence = batches.map((batch) => ({ batch_number: batch.batch_index + 1, observations: batch.report_data }));
  const prompt = `Create one ${detail} preliminary radiology report in ${language} from the complete-study batch evidence below.

Examination metadata supplied by the doctor:
- Template: ${report.template_id}
- Modality: ${String(report.modality)}
- Body part: ${String(report.body_part)}
- Examination: ${String(report.examination_type)}
- View or sequence: ${String(report.view_sequence || "Not provided")}
- Patient age: ${report.patient_age === null ? "Not provided" : String(report.patient_age)}
- Patient sex: ${String(report.patient_sex || "Not provided")}
- Clinical indication: ${String(report.clinical_indication || "Not provided")}
- Comparison information: ${String(report.comparison || "No previous study provided for comparison")}
- Total images analysed across all batches: ${report.analysis_total_images}
- Number of image batches: ${batches.length}

Use every examination-specific finding section exactly once and in this order:
${sections.map((section, index) => `${index + 1}. ${section}`).join("\n")}

Complete structured image-batch evidence:
${JSON.stringify(evidence)}

Set examination_name from the supplied examination metadata. Preserve the supplied clinical indication and comparison information. Do not introduce any observation that is not supported by this complete set of batch evidence.`;
  const parsed = await requestStructuredReport(RADIOLOGY_FINAL_SYSTEM_PROMPT, [{ type: "input_text", text: prompt }], "medium");
  return normaliseDoctorData(report, parsed);
}

async function releaseLease(admin: AdminClient, reportId: string, leaseToken: string, fields: Record<string, unknown> = {}) {
  const { error } = await admin.from("radiology_reports").update({
    ...fields,
    analysis_lease_token: null,
    analysis_lease_expires_at: null,
    updated_at: new Date().toISOString(),
  }).eq("id", reportId).eq("analysis_lease_token", leaseToken);
  if (error) console.error("Could not release radiology analysis lease");
}

function progressResponse(completed: number, total: number) {
  return response({ analysis_complete: false, completed_images: completed, total_images: total, finalising: completed >= total });
}

async function processAnalysisStep(admin: AdminClient, initialReport: ReportRow, userId: string, resume: boolean) {
  if (initialReport.analysis_pause_reason && !resume) {
    return response({ error: initialReport.generation_error || "Analysis is paused. Use Regenerate to resume completed batches." }, 409);
  }

  const leaseToken = crypto.randomUUID();
  const now = new Date();
  const { data: claimed } = await admin.from("radiology_reports").update({
    analysis_lease_token: leaseToken,
    analysis_lease_expires_at: new Date(now.getTime() + ANALYSIS_LEASE_MS).toISOString(),
  }).eq("id", initialReport.id).eq("user_id", userId)
    .or(`analysis_lease_expires_at.is.null,analysis_lease_expires_at.lt.${now.toISOString()}`)
    .select("id").maybeSingle();
  if (!claimed) return response({ error: "This study is already being analysed in another request." }, 409);

  let report = (await ownedReport(admin, initialReport.id, userId))!;
  try {
    if (report.analysis_pause_reason && !resume) {
      await releaseLease(admin, report.id, leaseToken);
      return response({ error: report.generation_error || "Analysis is paused." }, 409);
    }
    if (resume && report.analysis_resume_after && new Date(report.analysis_resume_after).getTime() > Date.now()) {
      await releaseLease(admin, report.id, leaseToken);
      return response({ error: "The AI service asked for a short pause. Please wait one minute before resuming." }, 429);
    }

    const startsNewRun = report.analysis_state === "idle" || report.analysis_state === "completed" || report.analysis_total_images === 0;
    if (startsNewRun) {
      const { count, error: countError } = await admin.from("radiology_report_images").select("id", { count: "exact", head: true }).eq("report_id", report.id);
      if (countError || !count || count > MAX_STUDY_IMAGES) throw new Error(`Between one and ${MAX_STUDY_IMAGES} uploaded images are required.`);
      await admin.from("radiology_report_analysis_batches").delete().eq("report_id", report.id);
      const { error } = await admin.from("radiology_reports").update({
        status: "processing",
        analysis_state: "processing",
        analysis_total_images: count,
        analysis_completed_images: 0,
        analysis_pause_reason: "",
        analysis_resume_after: null,
        generation_error: "",
        approved_at: null,
      }).eq("id", report.id).eq("analysis_lease_token", leaseToken);
      if (error) throw new Error("Could not start complete-study analysis.");
      report = (await ownedReport(admin, report.id, userId))!;
    } else {
      const { error } = await admin.from("radiology_reports").update({
        status: "processing",
        analysis_state: "processing",
        analysis_pause_reason: "",
        analysis_resume_after: null,
        generation_error: "",
        approved_at: null,
      }).eq("id", report.id).eq("analysis_lease_token", leaseToken);
      if (error) throw new Error("Could not resume complete-study analysis.");
      report = (await ownedReport(admin, report.id, userId))!;
    }

    if (!generationRateAllowed(userId)) {
      const message = "Image analysis limit reached. Completed batches are saved; please wait one minute before resuming.";
      await releaseLease(admin, report.id, leaseToken, {
        status: "failed",
        analysis_state: "paused",
        analysis_pause_reason: "rate_limit",
        analysis_resume_after: new Date(Date.now() + RATE_WINDOW_MS).toISOString(),
        generation_error: message,
      });
      return response({ error: message }, 429);
    }

    const total = report.analysis_total_images;
    const completed = report.analysis_completed_images;
    if (completed < total) {
      if (completed % ANALYSIS_BATCH_SIZE !== 0) throw new Error("Saved analysis progress is inconsistent. Please contact support before starting a new study.");
      const batchIndex = completed / ANALYSIS_BATCH_SIZE;
      const batchTotal = Math.ceil(total / ANALYSIS_BATCH_SIZE);
      const { data: existingBatch, error: existingError } = await admin.from("radiology_report_analysis_batches").select("id").eq("report_id", report.id).eq("batch_index", batchIndex).maybeSingle();
      if (existingError) throw new Error("Could not check saved batch progress.");
      if (existingBatch) {
        const nextCompleted = Math.min(total, completed + ANALYSIS_BATCH_SIZE);
        await releaseLease(admin, report.id, leaseToken, { analysis_completed_images: nextCompleted, analysis_state: "processing", status: "processing" });
        return progressResponse(nextCompleted, total);
      }

      const { data: rows, error: imagesError } = await admin.from("radiology_report_images").select("*").eq("report_id", report.id).order("sort_order").order("id").range(completed, Math.min(total, completed + ANALYSIS_BATCH_SIZE) - 1);
      if (imagesError || rows?.length !== Math.min(ANALYSIS_BATCH_SIZE, total - completed)) throw new Error("Could not load every image in the next batch. No images were skipped.");
      const images = await verifiedImages(admin, (rows ?? []) as ImageRow[]);
      const batchData = await generateBatchWithAi(report, images, batchIndex, batchTotal);
      const { error: batchInsertError } = await admin.from("radiology_report_analysis_batches").insert({
        report_id: report.id,
        user_id: userId,
        batch_index: batchIndex,
        image_ids: images.map((image) => image.id),
        report_data: batchData,
      });
      if (batchInsertError) {
        if (batchInsertError.code === "23505") {
          await releaseLease(admin, report.id, leaseToken, { analysis_state: "processing", status: "processing" });
          return progressResponse(completed, total);
        }
        throw new Error("Could not save the completed image batch.");
      }
      const nextCompleted = completed + images.length;
      await releaseLease(admin, report.id, leaseToken, {
        analysis_completed_images: nextCompleted,
        analysis_state: "processing",
        status: "processing",
      });
      return progressResponse(nextCompleted, total);
    }

    const { data: batches, error: batchesError } = await admin.from("radiology_report_analysis_batches").select("batch_index, report_data").eq("report_id", report.id).order("batch_index");
    if (batchesError || !batches?.length || batches.length !== Math.ceil(total / ANALYSIS_BATCH_SIZE)) throw new Error("One or more image batches are missing. Analysis cannot be finalised.");
    const reportData = await generateFinalWithAi(report, batches);
    const imageNotes = await readAllImages(admin, report.id);
    const coverageNotes = [...new Set((imageNotes ?? []).map((image) => String(image.analysis_note || "").split(" Archive entry:")[0]).filter(Boolean))];
    reportData.limitations = [...new Set([
      `Complete study analysis: all ${total} uploaded images were analysed in ${batches.length} image batches before final synthesis.`,
      "Every uploaded DICOM file was included, but only its first frame was converted. Uncompressed Part 10 conversion is not diagnostic-quality validation.",
      ...reportData.limitations,
      ...coverageNotes,
    ])].slice(0, 15);
    const batchCritical = batches.flatMap((batch) => normaliseDoctorData(report, batch.report_data).critical_findings);
    reportData.critical_findings = [...new Set([...batchCritical, ...reportData.critical_findings])].slice(0, 15);
    const finalReportData = normaliseDoctorData(report, reportData);

    const { data: updated, error: updateError } = await admin.from("radiology_reports").update({
      report_data: finalReportData,
      status: "generated",
      analysis_state: "completed",
      analysis_pause_reason: "",
      analysis_resume_after: null,
      analysis_lease_token: null,
      analysis_lease_expires_at: null,
      ai_model: MODEL,
      generation_error: "",
      approved_at: null,
      updated_at: new Date().toISOString(),
    }).eq("id", report.id).eq("analysis_lease_token", leaseToken).select("*").single();
    if (updateError) throw new Error("Could not save the generated report.");
    await createVersion(admin, report, finalReportData, "ai");
    return response({ analysis_complete: true, ...(await reportBundle(admin, updated as ReportRow)) });
  } catch (error) {
    const gatewayError = error instanceof GatewayError ? error : null;
    const paymentRequired = gatewayError?.code === "payment_required";
    const permissionDenied = gatewayError?.code === "permission_denied";
    const rateLimited = gatewayError?.code === "rate_limited";
    const message = paymentRequired
      ? "AI usage is unavailable until workspace credits are restored. Completed batches are saved."
      : permissionDenied
        ? "AI access was denied. Completed batches are saved; restore access before resuming."
        : rateLimited
          ? "The AI service is busy. Completed batches are saved; wait one minute before resuming."
          : error instanceof Error && !/SQL|key|token|secret/i.test(error.message)
            ? error.message
            : "The report could not be generated. Completed batches are preserved.";
    await releaseLease(admin, report.id, leaseToken, {
      status: "failed",
      analysis_state: paymentRequired || permissionDenied || rateLimited ? "paused" : "failed",
      analysis_pause_reason: paymentRequired ? "credits" : permissionDenied ? "provider_access" : rateLimited ? "rate_limit" : "",
      analysis_resume_after: rateLimited ? new Date(Date.now() + RATE_WINDOW_MS).toISOString() : null,
      generation_error: message.slice(0, 500),
    });
    const status = paymentRequired ? 402 : permissionDenied ? 403 : rateLimited ? 429 : 422;
    return response({ error: message }, status);
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);
  try {
    const user = await authenticate(req);
    if (!user) return response({ error: "Authentication required" }, 401);
    const admin: AdminClient = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
    if (!await subscriptionAllowed(admin, user.id)) {
      return response({ error: "Your free trial has ended. Upgrade to continue.", code: "TRIAL_EXPIRED" }, 403);
    }
    let raw: unknown;
    try { raw = await req.json(); } catch { return response({ error: "Invalid JSON body" }, 400); }
    const parsed = radiologyActionSchema.safeParse(raw);
    if (!parsed.success) return response({ error: parsed.error.issues[0]?.message ?? "Invalid request" }, 400);
    const body = parsed.data;

    if (body.action === "list") {
      const { data: reports, error } = await admin.from("radiology_reports").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(100);
      if (error) throw new Error("Could not load radiology history.");
      const patientIds = [...new Set((reports ?? []).map((report) => report.patient_id).filter(Boolean))];
      const { data: patients } = patientIds.length ? await admin.from("patients").select("id, name").in("id", patientIds).eq("user_id", user.id) : { data: [] };
      const names = new Map((patients ?? []).map((patient) => [patient.id, patient.name]));
      return response({ reports: (reports ?? []).map((report) => ({ ...report, patient_name: report.patient_id ? names.get(report.patient_id) : undefined })) });
    }

    if (body.action === "create") {
      const { data: patient, error: patientError } = await admin.from("patients").select("id").eq("id", body.patient_id).eq("user_id", user.id).maybeSingle();
      if (patientError || !patient) return response({ error: "Select a valid patient from your records." }, 400);
      const { data: report, error } = await admin.from("radiology_reports").insert({
        user_id: user.id,
        patient_id: body.patient_id,
        consent_confirmed_at: new Date().toISOString(),
        template_id: body.template_id,
        modality: body.modality,
        body_part: body.body_part,
        examination_type: body.examination_type,
        view_sequence: body.view_sequence,
        patient_age: body.patient_age,
        patient_sex: body.patient_sex,
        clinical_indication: body.clinical_indication,
        comparison: body.comparison,
        detail_level: body.detail_level,
        language: body.language,
        status: "draft",
      }).select("*").single();
      if (error) throw new Error("Could not create the radiology report.");
      return response({ report });
    }

    if (!("report_id" in body)) return response({ error: "A report ID is required." }, 400);
    const activeReport = await ownedReport(admin, body.report_id, user.id);
    if (!activeReport) return response({ error: "Report not found." }, 404);

    if (body.action === "get") return response(await reportBundle(admin, activeReport));
    if (body.action === "generate") {
      // Send headers immediately and keep the connection alive while the bounded
      // batch runs. A disconnected client never starts a second inference call.
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        async start(controller) {
          let connected = true;
          const send = (value: unknown) => {
            if (!connected) return;
            try { controller.enqueue(encoder.encode(JSON.stringify(value) + "\n")); }
            catch { connected = false; }
          };
          send({ type: "working" });
          const heartbeat = setInterval(() => send({ type: "working" }), 5000);
          try {
            const result = await processAnalysisStep(admin, activeReport, user.id, body.resume ?? false);
            send({ type: "result", status: result.status, data: await result.json() });
          } catch {
            send({ type: "result", status: 500, data: { error: "Analysis was interrupted. Reopen this study to check saved progress before resuming." } });
          } finally {
            clearInterval(heartbeat);
            if (connected) { try { controller.close(); } catch { /* Client disconnected. */ } }
          }
        },
      });
      return new Response(stream, { headers: { ...corsHeaders, "Content-Type": "application/x-ndjson", "Cache-Control": "no-cache" } });
    }

    if (body.action === "delete") {
      if (activeReport.analysis_lease_expires_at && new Date(String(activeReport.analysis_lease_expires_at)).getTime() > Date.now()) return response({ error: "Wait for the current analysis batch before deleting this study." }, 409);
      const images = await readAllImages(admin, activeReport.id);
      const paths = (images ?? []).flatMap((image) => [image.storage_path, image.rendered_storage_path].filter((path): path is string => Boolean(path)));
      if (paths.length) {
        for (let start = 0; start < paths.length; start += 100) {
          const { error } = await admin.storage.from(BUCKET).remove(paths.slice(start, start + 100));
          if (error) throw new Error("Could not remove the private study images.");
        }
      }
      const { error } = await admin.from("radiology_reports").delete().eq("id", activeReport.id).eq("user_id", user.id);
      if (error) throw new Error("Could not delete the radiology report.");
      return response({ deleted: true });
    }

    if (body.action === "prepare_uploads") {
      const { count } = await admin.from("radiology_report_images").select("id", { count: "exact", head: true }).eq("report_id", activeReport.id);
      if ((count ?? 0) > 0) return response({ error: "Images have already been prepared for this study. Open it to resume or regenerate the report." }, 409);
      const prepared = [];
      for (let start = 0; start < body.images.length; start += 10) {
        const chunk = body.images.slice(start, start + 10);
        const results = await Promise.all(chunk.map(async (image, offset) => {
          const index = start + offset;
          const isDicom = image.mime_type === "application/dicom";
          const basePath = `${user.id}/${activeReport.id}/${crypto.randomUUID()}`;
          const storagePath = `${basePath}.${isDicom ? "dcm" : image.mime_type.split("/")[1]}`;
          const renderedPath = isDicom ? `${basePath}-first-frame.png` : null;
          const { data: originalUpload, error: originalError } = await admin.storage.from(BUCKET).createSignedUploadUrl(storagePath);
          if (originalError) throw new Error("Could not prepare a secure image upload.");
          let renderedUpload = null;
          if (renderedPath) {
            const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(renderedPath);
            if (error) throw new Error("Could not prepare the DICOM preview upload.");
            renderedUpload = data;
          }
          return { id: crypto.randomUUID(), image, index, storagePath, renderedPath, originalUpload, renderedUpload };
        }));
        prepared.push(...results);
      }

      const { error: insertError } = await admin.from("radiology_report_images").insert(prepared.map((entry) => ({
        id: entry.id,
        report_id: activeReport.id,
        user_id: user.id,
        original_name: entry.image.original_name,
        mime_type: entry.image.mime_type,
        storage_path: entry.storagePath,
        rendered_storage_path: entry.renderedPath,
        size_bytes: entry.image.size_bytes,
        analysis_note: entry.image.analysis_note,
        upload_status: "pending",
        sort_order: entry.index,
      })));
      if (insertError) throw new Error("Could not save the image references.");
      const uploads = prepared.map((entry) => ({
        image_id: entry.id,
        storage_path: entry.storagePath,
        upload_token: entry.originalUpload.token,
        rendered_storage_path: entry.renderedPath,
        rendered_upload_token: entry.renderedUpload?.token ?? null,
      }));
      if (uploads.some((upload) => !upload.image_id)) throw new Error("Could not match all secure image uploads.");
      await admin.from("radiology_reports").update({
        status: "uploading",
        analysis_state: "idle",
        analysis_total_images: 0,
        analysis_completed_images: 0,
        analysis_pause_reason: "",
        analysis_resume_after: null,
        updated_at: new Date().toISOString(),
      }).eq("id", activeReport.id);
      return response({ uploads });
    }

    if (body.action === "save" || body.action === "approve") {
      if (activeReport.status === "processing" || activeReport.status === "uploading") return response({ error: "Wait for image analysis to finish before saving." }, 409);
      const reportData = normaliseDoctorData(activeReport, body.report_data);
      if (body.action === "approve") {
        if (reportData.findings.some((finding) => !finding.observations.trim()) || !reportData.impression.some((item) => item.trim())) {
          return response({ error: "Complete the findings and impression before approving the report." }, 400);
        }
      }
      const approved = body.action === "approve";
      const { data: updated, error } = await admin.from("radiology_reports").update({
        report_data: reportData,
        status: approved ? "approved" : "generated",
        approved_at: approved ? new Date().toISOString() : null,
        generation_error: "",
        updated_at: new Date().toISOString(),
      }).eq("id", activeReport.id).select("*").single();
      if (error) throw new Error("Could not save the report.");
      await createVersion(admin, activeReport, reportData, approved ? "approval" : "doctor");
      return response(await reportBundle(admin, updated as ReportRow));
    }

    return response({ error: "Unsupported radiology action" }, 400);
  } catch (error) {
    console.error("Radiology report request failed", error instanceof Error ? error.message : "Unknown error");
    return response({ error: error instanceof Error && !/SQL|key|token|secret/i.test(error.message) ? error.message : "The radiology request could not be completed." }, 500);
  }
});
