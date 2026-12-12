# ShadowMD Architecture Audit and Proposed Implementation Plan

## Audit scope and boundary

Read-only review of the existing React/Vite application, all registered routes and major clinical workflows, all 12 Edge Function entry points, shared input validation, 10 checked-in database migrations, the live database schema/RLS policies, configured secret names, dependencies, and the public landing page in the preview. No application code, live database rows, schema, storage, or deployed functions were changed. No patient records were queried. The public landing page rendered successfully in the preview; signed-in workflows and live clinical calls were not exercised.

This is an architecture and source-security review, not a penetration test, clinical validation, legal opinion, or verification of deployed function settings.

## Existing architecture

- **Web app:** React 18, TypeScript, Vite 5, Tailwind 3, and React Router 6. The app is a client-rendered SPA; dashboard screens are protected by Supabase Auth and subscription checks. The codebase has about 153 source files, 12 Edge Function entry points, 10 migrations, and one small existing test.
- **Backend:** Lovable Cloud-hosted PostgreSQL and Supabase Auth, called directly by the frontend client and by Edge Functions. Five public application tables currently exist: `patients`, `consultations`, `subscriptions`, `payments`, and `trial_devices`.
- **AI:** Current clinical calls use the Lovable AI Gateway from server-side Edge Functions. Text consultation, Copilot, and EviSmart use Google Gemini 3 Flash Preview; image analysis/comparison uses Gemini 2.5 Flash. No direct OpenAI model call was found in the application code. Public legal copy mentions OpenAI through the gateway, so it should be reconciled with the actual deployed model/provider configuration before product expansion.
- **Credentials:** The available secret inventory contains the managed AI Gateway credential and Razorpay credentials. The frontend Supabase client uses only public Vite configuration. The tracked `.env` currently contains only `VITE_SUPABASE_*` variable names; these are public client configuration, not service credentials. A pattern-based source scan found no high-confidence private-key literals; that is not a substitute for a full secret-history review.
- **Existing clinical workflows:** Patient-linked symptom consultation, consent checkbox, specialty and learning mode, AI differential/safety/treatment output, SOAP summary, consultation history, patient records, EviSmart, OPD Copilot, and a general raster-image analysis/comparison flow. English/Hindi/Marathi and other language UI/voice support are present.
- **Radiology boundary:** Existing image analysis is a general image upload flow sent to a general-purpose vision model. The project does not currently have a chest-X-ray worklist, DICOM parser/viewer, series-level CT/MRI support, radiologist review queue, or independent clinical validation evidence.
- **Storage and retrieval:** The live project has no Storage buckets, no `vector` extension, and no document, chunk, embedding, source-catalogue, or semantic-search tables. There is no PDF ingestion/indexing or evidence retrieval service. Existing “evidence” fields are AI output, not provenance-linked retrieval citations.
- **Live access controls:** RLS is enabled on all five current tables. Live policies are owner-scoped for patients, consultations, payments, subscriptions, and trial-device reads; missing client write policies on billing/trial tables keep those writes server-controlled. The live policy formerly allowing broad trial-device reads is no longer present. The existing consultation-to-patient foreign key does not itself enforce that both rows belong to the same doctor.
- **Administration:** No protected application role table was found. The admin data function checks a hard-coded email, while its self-service test-trial actions are handled before that check. Admin login/dashboard files exist but are not registered in the current route tree.
- **Private health information:** Symptoms, notes, images, and case details are sent to the AI Gateway for inference. Offline symptoms/notes are stored in browser `localStorage`; the inspected queue is not user-scoped and the app’s current offline sync path is incomplete. EviSmart and Copilot results are held in page state rather than saved as consultations. The current consent and legal pages disclose possible processing outside India.

## High-priority findings to address before expanding clinical use

1. **Trial controls:** `admin-data` permits an authenticated user to invoke `set-test-trial` for their own account before the administrator gate. Repeated calls can reset a plan; the database trigger also overwrites trial dates to three days on insert.
2. **Subscription expiry:** All four AI functions treat `plan_status = active` as allowed before comparing the subscription end date, so an expired paid period is not rejected by that check.
3. **Payment verification integrity:** Payment functions validate a Razorpay signature but do not fetch authoritative captured payment/order details and verify owner, amount, currency, capture state, and one-time use before granting access. The payment identifier fields are not unique. This is a replay/idempotency and billing-integrity risk visible in source, not a claim that misuse was observed.
4. **Administrative authorization:** A hard-coded email check is not a maintainable role model; test-trial actions bypass it. A protected role assignment and a single server-side role check should precede any admin feature.
5. **Patient linkage:** RLS scopes consultation rows to the doctor, but the schema’s simple patient foreign key does not guarantee that the selected patient belongs to that same doctor.
6. **Clinical-data handling:** Offline clinical text can remain in origin-wide browser storage, and storage/retention, deletion, processor-region, and user-scoped cleanup need a deliberate policy before adding documents or feedback.
7. **Model output handling:** Several functions parse model-produced JSON and rely on prompt shape or TypeScript casts rather than consistently validating the full response at runtime.

The security scan results available in this audit were dated November 26, 2026 and had no findings for their listed checks. They are not a fresh penetration test and do not negate the source-review issues above. No authenticated production workflow was exercised.

## Proposed architecture and schema

Keep the existing patient and consultation tables as the separate, doctor-owned clinical-record domain. Keep the general, approved medical knowledge corpus in its own domain. Patient-identifiable data must not be ingested into the shared knowledge corpus or used for general model training. Curated cases must be de-identified, rights-reviewed, and explicitly approved before retrieval use.

```text
user_roles (protected administrator assignments)
    └── administrators manage sources, documents, approvals, and reviews

medical_sources ──< medical_documents ──< medical_document_versions
                         │                         └── document_processing_jobs
                         ├── clinical_guidelines
                         └── clinical_cases (de-identified, reviewed)

medical_document_versions ──< medical_chunks ──< medical_embeddings (pgvector)
medical_sources ──< drug_database (each entry cites reviewed sources)

ai_response_runs ──< doctor_feedback
ai_evaluation_cases ──< ai_evaluations
knowledge_audit_logs record administrator actions without patient payloads
```

| Table | Proposed purpose and main fields |
|---|---|
| `user_roles` | Protected user-to-role assignments (for example, `admin`); only trusted server-side administration grants roles. Never derive privileges from editable user metadata. |
| `medical_sources` | Publisher/authority, source URL, licence/terms, specialty scope, provenance notes, and review metadata. |
| `medical_documents` | Requested document title, author/publisher, specialty, publication date, source URL, licence snapshot, upload date, review state, expiry/review date, and current version. Include a document type for guidelines, research, drug references, and reviewed cases. |
| `medical_document_versions` | Append-only version label, private storage path, content hash for duplicate detection, upload/review timestamps, and extraction/indexing state. A new upload creates a version rather than overwriting the approved file. |
| `document_processing_jobs` | Durable, deduplicated job state, attempt count, error category, and progress for extraction, chunking, and embedding; no polling-only design for normal processing. |
| `medical_chunks` | Version reference, text, page number when available, section/heading, order, and source citation metadata. |
| `medical_embeddings` | Chunk reference, embedding model identifier, native vector, and creation metadata. Resolve the current Gateway embedding model and its native vector size before the migration; do not silently reduce embedding dimensions. |
| `clinical_guidelines` | Structured guideline metadata and recommendation sections linked to an approved document/version and source. |
| `drug_database` | Generic drug name, indication, adult/child/pregnancy cautions, contraindications, adverse effects, interactions, and source/version references. Dosage is shown only when supported by reviewed sources and sufficient patient context. |
| `clinical_cases` | De-identified educational cases, specialty, approval state, source/version, and reviewer. Separate from `patients` and `consultations`. |
| `ai_response_runs` | Minimal provenance handle for a generated response: feature, model/version, timestamp, cited source/version IDs, and output hash. Avoid retaining raw PHI by default. |
| `doctor_feedback` | Response-run reference, doctor, structured feedback category, optional comment, review status, and reviewer. Feedback is for review, not automatic model training. |
| `ai_evaluation_cases` | Clinician-authored, non-identifiable test inputs and approved expected-answer/rubric data. |
| `ai_evaluations` | Evaluation case, model/version, measured accuracy/coverage/citation/safety scores, reviewer, and result. |
| `knowledge_audit_logs` | Administrator upload, version, approve/reject, and role actions with actor/time/target; exclude patient text and secrets. |

All new public tables should have explicit grants, RLS, owner/administrator or server-only policies, and indexes in the same migration. Only approved, in-date document versions are eligible for retrieval. Raw knowledge files stay in a private Storage bucket; browser clients cannot directly read the corpus. Admin actions use authenticated Edge Functions with role checks. RAG returns citation metadata (title, source, version, page/section, URL) only from retrieved records, distinguishes uncertainty, says when evidence is insufficient, and preserves emergency warnings and clinician judgment.

### Specialty catalogue

General Medicine, Cardiology, Neurology, Dermatology, Orthopaedics, Gynaecology, Paediatrics, Radiology, Pharmacology, General Surgery, ENT, and Dentistry. Store stable specialty identifiers so new specialties do not require a table redesign.

### RAG and document processing

1. An authorized administrator uploads a PDF to private Storage and submits metadata; the original is immutable per version and checked by content hash for duplicates.
2. A durable job extracts text and page boundaries, cleans it, and creates bounded, section-aware chunks. Failures are visible to admins and retry safely; large files do not hold open a browser request.
3. The server generates embeddings using a workspace-supported Gateway embedding model, stores the model identifier with each vector, and builds a similarity index with specialty and approval filters.
4. A doctor invokes `shadowmd-clinical-rag`; the server authenticates and checks entitlement, embeds the question, searches only approved/unexpired material, ranks passages, and asks the selected existing Gateway integration to produce a structured, schema-validated answer with source IDs.
5. The response is checked so every citation resolves to a retrieved passage; unsupported claims are marked uncertain or omitted. Query/response retention is minimized and governed separately from consultation records.

## Phased implementation and migration strategy

### Phase 1 — audit (complete)

Inventory routes, clinical workflows, AI/provider calls, Edge Functions, live schema and policies, secret locations, and reusable UI. No production application or database changes were made.

### Phase 2 — security foundation and Knowledge Centre

Before document features, replace ad-hoc admin checks with protected roles and server-side authorization. Add the private knowledge bucket, source/document/version/job tables, specialty catalogue, approval/rejection and version UI, and audit events. Keep all existing tables and screens intact. Test admin versus non-admin access, private file access, and approval state transitions.

### Phase 3 — processing and retrieval data

Enable pgvector after confirming Cloud support, add chunks/embeddings/guidelines/drug/case structures, and implement bounded background ingestion plus duplicate detection. Test PDF extraction and page citations, retries, duplicate uploads, specialty filtering, and that rejected/pending/expired documents never appear in search.

### Phase 4 — clinical RAG

Add an authenticated `shadowmd-clinical-rag` Edge Function and connect it to an existing clinical screen without replacing existing analysis. Use a typed Gateway SDK call, validated request/response contracts, source-grounded citations, explicit insufficient-evidence behavior, safety escalation, and privacy-minimizing logs. Verify citations against retrieved passages and verify unauthorized callers cannot retrieve content.

### Phase 5 — clinical quality and feedback

Add structured response feedback and an administrator review queue. Create clinician-approved evaluation cases and measurements for diagnostic coverage, drug safety, citation accuracy, hallucinations, and consistency. Do not automatically train on feedback or identifiable patient records. Add source-linked drug information only after authoritative content and patient context are sufficient.

### Phase 6 — radiology workflow

Keep imaging separate from text RAG. Begin with chest X-ray upload, image-quality checks, modality confirmation, a vision-assisted structured report, limitations/uncertainty, and radiologist review. Treat current general image analysis as decision support, not a validated diagnostic system. Plan CT/MRI only with DICOM and series-level processing, not by treating DICOM as ordinary image files.

### Phase 7 — administrator dashboard and operations

Add role-protected document/job/feedback/evaluation metrics, recent uploads, approval state, failed jobs, and indexed-chunk counts. Keep each count derived from authorized operational records, not fabricated sample content.

### Safe migration sequence

1. Preserve all existing tables and APIs; introduce additive migrations only after approval. No existing clinical or billing tables are renamed or removed.
2. First add role and knowledge metadata/job tables, with explicit grants, RLS, policies, and indexes in the same migration. Add Storage separately through the Storage API, then add object policies.
3. Apply and verify each additive migration, regenerate database types, deploy only the new/changed functions, and run tests against non-production fixtures or the project’s isolated environment where available.
4. Add pgvector and retrieval tables only after the actual embedding model and vector size are confirmed. Keep old workflows available behind a staged feature switch while RAG is evaluated.
5. Backfill no patient data into knowledge tables. Import only source material with documented rights, provenance, specialty, and review/expiry dates.
6. Promote one phase at a time after the owner approves its clinical, security, and operational checks. Keep rollback additive (disable the feature/route and stop ingestion); do not delete legacy data as part of rollout.

## Hosting, privacy, and medical-safety constraints

- The current Lovable Cloud database is in Tokyo, as confirmed in this audit; the earlier availability check found no standard India region. If India-only data residency is mandatory, do not treat the current Cloud database or unverified AI inference region as satisfying that requirement. Choose/approve a compatible India-hosted destination and plan a separate controlled migration before placing new knowledge or patient data there.
- The AI Gateway/provider inference region and retention settings for each chosen model must be checked before promising India-only processing. Existing privacy/consent copy describes possible processing outside India; update it only after the actual processors and retention terms are confirmed.
- DPDP language in product copy is not evidence of legal compliance. Retention, deletion, consent, processor terms, breach response, and any cross-border transfers need an explicit operational/legal review.
- No medical source is bundled or treated as evidence by this proposal. Real documents require licence/terms review and medical approval; no fake clinical documents or evaluation answers should be seeded.
- No independent clinical validation has been established for the current vision model. Continue to label outputs as assistive and require clinician/radiologist review.

## Owner decisions required before implementation

1. Approve or revise this architecture and phased migration plan.
2. Confirm whether India-only storage and AI processing is a hard requirement or a preference when regions are available. This determines whether the current Lovable Cloud instance may be used for Phase 2 or whether hosting must be solved first.

Until these are answered and the plan is approved, no app code, production schema, storage bucket, or deployed function will be changed.