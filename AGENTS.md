# Agent instructions

- Keep administrator-only knowledge metadata, uploads, review decisions, and role checks in authenticated Edge Functions; verify the protected role before using service access so client input cannot grant privileges.
- Store Knowledge Centre PDFs in the private `medical-knowledge` bucket using a new storage path for every version; only approved versions from approved sources may be eligible for future retrieval.