# Agent instructions

- Keep administrator-only knowledge metadata, uploads, review decisions, and role checks in authenticated Edge Functions; verify the protected role before using service access so client input cannot grant privileges.
- Store Knowledge Centre PDFs in the private `medical-knowledge` bucket using a new storage path for every version; only approved versions from approved sources may be eligible for future retrieval.
- Keep the AI Radiology Report Generator separate from Image Dx; its authenticated `radiology-reports` function owns AI analysis and versioned report workflows, while originals and derived first-frame DICOM images stay in the private `radiology-images` bucket.