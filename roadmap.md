# ShadowMD roadmap

## Completed

- Faster-model benchmark completed: all 112 synthetic DICOM-derived files analysed with GPT-5.4 mini in 274.9 seconds, plus 77.3 seconds of uploads. The one-to-two-minute target was not met. Completed-output display and mandatory disclaimer verified separately without repeating AI calls. Synthetic results do not validate clinical accuracy.

- Generation streams keepalive frames with actionable terminal errors; five-image downloads run concurrently, final synthesis uses medium reasoning with the existing model, and interruption recovery displays saved counts without automatically replaying inference.

- Phase 1: Read-only architecture audit and additive implementation plan.
- Phase 2: Protected Medical Knowledge Centre foundation, source/document review queue, private PDF uploads, and role-based administrator access.
- Phase 6 (owner-requested expansion): Separate AI Radiology Report Generator for X-ray, CT and MRI, with editable structured reports, private JPG/PNG/WebP and DICOM uploads, first-frame DICOM conversion, authenticated history, doctor approval, PDF/print export, and explicit radiologist-review safeguards.
- Complete DICOM ZIP studies retain and analyse every file in resumable five-image batches, preserve progress, report full-study coverage accurately, and surface actionable service errors.

## Planned, not started

- Phase 3: PDF extraction, chunking, deduplicated background processing, and embeddings after confirming the supported embedding model and vector dimensions.
- Phase 4: Authenticated clinical RAG with approved, current, source-verified citations.
- Phase 5: Clinician-reviewed response feedback and evaluation cases; feedback is not training data by default.
- Phase 7: Extend operations dashboard with processing, review, feedback, and evaluation metrics.

Proceed one phase at a time after the owner reviews the previous phase; preserve existing consultation and billing flows.
