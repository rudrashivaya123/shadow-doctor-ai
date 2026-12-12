import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  ArrowLeft, BookOpenCheck, Check, FilePlus2, FileText, FlaskConical,
  Loader2, LockKeyhole, Plus, ShieldCheck, Upload, X,
} from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import AppFooter from "@/components/AppFooter";
import { supabase } from "@/integrations/supabase/client";
import { canApproveVerifiedCase, canReviewVersion, validateKnowledgePdf } from "@/pages/knowledgeCentreUtils";

const BUCKET = "medical-knowledge";
const QUERY_KEY = ["knowledge-centre-admin"];

type Tab = "overview" | "sources" | "documents";
type ReviewStatus = "pending" | "approved" | "rejected";

interface Specialty {
  specialty_id: string;
  name: string;
  sort_order: number;
  is_active: boolean;
}

interface Source {
  id: string;
  name: string;
  publisher: string;
  source_url: string | null;
  license_information: string;
  specialty_id: string | null;
  provenance_notes: string;
  review_status: ReviewStatus;
  review_notes: string;
  created_at: string;
}

interface MedicalDocument {
  id: string;
  source_id: string | null;
  title: string;
  document_type: "clinical_guideline" | "research" | "drug_reference" | "verified_case";
  author_publisher: string;
  specialty_id: string;
  publication_date: string | null;
  source_url: string | null;
  license_information: string;
  review_due_date: string | null;
  expires_at: string | null;
  deidentified: boolean;
  rights_reviewed: boolean;
  created_at: string;
}

interface DocumentVersion {
  id: string;
  document_id: string;
  version_label: string;
  storage_path: string;
  review_status: ReviewStatus;
  uploaded_at: string;
  reviewed_at: string | null;
  review_notes: string;
}

interface ProcessingJob {
  id: string;
  status: string;
  job_type: string;
  created_at: string;
  error_code: string | null;
}

interface KnowledgeData {
  specialties: Specialty[];
  sources: Source[];
  documents: MedicalDocument[];
  versions: DocumentVersion[];
  jobs: ProcessingJob[];
}

interface SourceForm {
  name: string;
  publisher: string;
  source_url: string;
  license_information: string;
  specialty_id: string;
  provenance_notes: string;
}

interface DocumentForm {
  source_id: string;
  title: string;
  document_type: MedicalDocument["document_type"];
  author_publisher: string;
  specialty_id: string;
  publication_date: string;
  source_url: string;
  license_information: string;
  review_due_date: string;
  expires_at: string;
  version_label: string;
  deidentified: boolean;
  rights_reviewed: boolean;
}

type UploadJob =
  | { kind: "new"; file: File; values: Omit<DocumentForm, "source_id"> & { source_id: string } }
  | { kind: "version"; file: File; document_id: string; version_label: string };

const blankSource: SourceForm = {
  name: "", publisher: "", source_url: "", license_information: "", specialty_id: "", provenance_notes: "",
};
const blankDocument: DocumentForm = {
  source_id: "", title: "", document_type: "clinical_guideline", author_publisher: "",
  specialty_id: "", publication_date: "", source_url: "", license_information: "",
  review_due_date: "", expires_at: "", version_label: "1.0", deidentified: false, rights_reviewed: false,
};

async function adminRequest<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("knowledge-admin", { body });
  if (error) {
    const response = (error as unknown as { context?: Response }).context;
    if (response && typeof response.json === "function") {
      const payload = await response.clone().json().catch(() => null) as { error?: string } | null;
      if (payload?.error) throw new Error(payload.error);
    }
    throw new Error("The Knowledge Centre request could not be completed.");
  }
  return data as T;
}

async function uploadAndRegister(job: UploadJob) {
  const validationError = await validateKnowledgePdf(job.file);
  if (validationError) throw new Error(validationError);

  const ticket = await adminRequest<{ path: string; token: string }>({
    action: "create_upload_url",
    ...(job.kind === "version" ? { document_id: job.document_id } : {}),
  });
  const { error: uploadError } = await supabase.storage
    .from(BUCKET)
    .uploadToSignedUrl(ticket.path, ticket.token, job.file, {
      contentType: "application/pdf",
      cacheControl: "3600",
    });
  if (uploadError) throw new Error("The PDF upload failed. Check your connection and try again.");

  try {
    if (job.kind === "new") {
      return await adminRequest({
        action: "create_document",
        ...job.values,
        publication_date: job.values.publication_date || null,
        source_url: job.values.source_url || null,
        review_due_date: job.values.review_due_date || null,
        expires_at: job.values.expires_at || null,
        storage_path: ticket.path,
      });
    }
    return await adminRequest({
      action: "add_version",
      document_id: job.document_id,
      version_label: job.version_label,
      storage_path: ticket.path,
    });
  } catch (error) {
    await adminRequest({ action: "discard_upload", storage_path: ticket.path }).catch(() => undefined);
    throw error;
  }
}

const statusVariant = (status: ReviewStatus): "default" | "secondary" | "destructive" => {
  if (status === "approved") return "default";
  if (status === "rejected") return "destructive";
  return "secondary";
};

const statusLabel = (status: ReviewStatus) => status === "pending" ? "Pending review" : status;
const dateLabel = (value: string | null | undefined) => value ? new Date(value).toLocaleDateString() : "—";

function Field({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return <div className="space-y-2"><Label htmlFor={htmlFor}>{label}</Label>{children}</div>;
}

function SelectClass() {
  return "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
}

export default function KnowledgeCentrePage() {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>("overview");
  const [search, setSearch] = useState("");
  const [sourceForm, setSourceForm] = useState<SourceForm>(blankSource);
  const [documentForm, setDocumentForm] = useState<DocumentForm>(blankDocument);
  const [documentFile, setDocumentFile] = useState<File | null>(null);
  const [documentFileKey, setDocumentFileKey] = useState(0);
  const [versionDocumentId, setVersionDocumentId] = useState<string | null>(null);
  const [versionLabel, setVersionLabel] = useState("2.0");
  const [versionFile, setVersionFile] = useState<File | null>(null);
  const [versionFileKey, setVersionFileKey] = useState(0);

  const query = useQuery({
    queryKey: QUERY_KEY,
    queryFn: () => adminRequest<KnowledgeData>({ action: "list" }),
  });
  const data = query.data;
  const sources = data?.sources ?? [];
  const documents = data?.documents ?? [];
  const versions = data?.versions ?? [];
  const specialties = data?.specialties ?? [];

  const sourcesById = useMemo(() => new Map(sources.map((source) => [source.id, source])), [sources]);
  const versionsByDocument = useMemo(() => {
    const grouped = new Map<string, DocumentVersion[]>();
    for (const version of versions) {
      const current = grouped.get(version.document_id) ?? [];
      current.push(version);
      grouped.set(version.document_id, current);
    }
    return grouped;
  }, [versions]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  const sourceMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => adminRequest(body),
    onSuccess: () => {
      setSourceForm(blankSource);
      refresh();
      toast.success("Source saved for review.");
    },
    onError: (error) => toast.error(error.message),
  });
  const reviewMutation = useMutation({
    mutationFn: (body: Record<string, unknown>) => adminRequest(body),
    onSuccess: () => {
      refresh();
      toast.success("Review status updated.");
    },
    onError: (error) => toast.error(error.message),
  });
  const uploadMutation = useMutation({
    mutationFn: uploadAndRegister,
    onSuccess: (_result, job) => {
      setDocumentFile(null);
      setVersionFile(null);
      setDocumentFileKey((key) => key + 1);
      setVersionFileKey((key) => key + 1);
      if (job.kind === "new") setDocumentForm(blankDocument);
      else setVersionDocumentId(null);
      refresh();
      toast.success(job.kind === "new" ? "Document uploaded and added to the review queue." : "New version uploaded for review.");
    },
    onError: (error) => toast.error(error.message),
  });

  const today = new Date().toISOString().slice(0, 10);
  const approvedDocuments = documents.filter((document) => {
    const sourceApproved = sourcesById.get(document.source_id || "")?.review_status === "approved";
    const notExpired = !document.expires_at || document.expires_at >= today;
    const reviewCurrent = !document.review_due_date || document.review_due_date >= today;
    return sourceApproved && notExpired && reviewCurrent
      && (versionsByDocument.get(document.id) ?? []).some((version) => version.review_status === "approved");
  }).length;
  const pendingReviews = sources.filter((source) => source.review_status === "pending").length
    + versions.filter((version) => version.review_status === "pending").length;
  const failedJobs = (data?.jobs ?? []).filter((job) => job.status === "failed").length;
  const normalizedSearch = search.trim().toLowerCase();
  const filteredSources = sources.filter((source) =>
    `${source.name} ${source.publisher} ${source.license_information} ${source.provenance_notes}`.toLowerCase().includes(normalizedSearch)
  );
  const filteredDocuments = documents.filter((document) =>
    `${document.title} ${document.author_publisher} ${documentTypeLabel(document.document_type)} ${sourcesById.get(document.source_id || "")?.name || ""} ${specialties.find((item) => item.specialty_id === document.specialty_id)?.name || ""}`.toLowerCase().includes(normalizedSearch)
  );

  const submitSource = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    sourceMutation.mutate({
      action: "create_source",
      ...sourceForm,
      source_url: sourceForm.source_url || null,
      specialty_id: sourceForm.specialty_id || null,
    });
  };

  const submitDocument = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!documentFile) {
      toast.error("Choose a PDF file first.");
      return;
    }
    uploadMutation.mutate({ kind: "new", file: documentFile, values: documentForm });
  };

  const submitVersion = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!versionDocumentId || !versionFile) {
      toast.error("Choose a PDF file first.");
      return;
    }
    uploadMutation.mutate({ kind: "version", file: versionFile, document_id: versionDocumentId, version_label: versionLabel });
  };

  if (query.isLoading) {
    return <main className="min-h-screen bg-background flex items-center justify-center" aria-label="Loading Knowledge Centre">
      <Loader2 className="h-7 w-7 animate-spin text-primary" aria-hidden="true" />
    </main>;
  }

  if (query.isError || !data) {
    return <main className="min-h-screen bg-background p-6 sm:p-10">
      <div className="mx-auto max-w-3xl space-y-5">
        <Link to="/dashboard" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to ShadowMD
        </Link>
        <Card className="border-destructive/40">
          <CardHeader><CardTitle className="flex items-center gap-2"><LockKeyhole className="h-5 w-5 text-destructive" aria-hidden="true" /> Administrator access required</CardTitle></CardHeader>
          <CardContent className="space-y-3 text-sm text-muted-foreground">
            <p>{query.error instanceof Error ? query.error.message : "This section is restricted to authorized administrators."}</p>
            <p>Sign in with the administrator account or return to the main app.</p>
          </CardContent>
        </Card>
      </div>
    </main>;
  }

  return (
    <main className="min-h-screen bg-background" aria-labelledby="knowledge-centre-title">
      <div className="mx-auto max-w-7xl space-y-7 p-4 sm:p-6 lg:p-8">
        <header className="flex flex-col gap-5 border-b border-border/70 pb-6 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-3">
            <Link to="/dashboard" className="inline-flex items-center gap-2 text-sm text-muted-foreground transition-colors hover:text-foreground">
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to ShadowMD
            </Link>
            <div className="flex items-start gap-3">
              <div className="mt-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <BookOpenCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <h1 id="knowledge-centre-title" className="text-xl font-bold tracking-tight sm:text-2xl">ShadowMD Medical Knowledge Centre</h1>
                <p className="mt-1 max-w-2xl text-sm text-muted-foreground">Curate licensed medical references and review each version before it can be considered for clinical retrieval.</p>
              </div>
            </div>
          </div>
          <div className="inline-flex w-fit items-center gap-2 rounded-full border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
            <ShieldCheck className="h-4 w-4 text-primary" aria-hidden="true" /> Administrator-only workspace
          </div>
        </header>

        <nav className="flex flex-wrap gap-2" aria-label="Knowledge Centre sections">
          {([
            ["overview", "Overview"], ["sources", "Sources"], ["documents", "Documents & versions"],
          ] as const).map(([value, label]) => (
            <Button key={value} type="button" size="sm" variant={tab === value ? "default" : "outline"}
              aria-current={tab === value ? "page" : undefined} onClick={() => setTab(value)}>
              {label}
            </Button>
          ))}
        </nav>

        {tab === "overview" && (
          <section className="space-y-6" aria-labelledby="overview-heading">
            <div>
              <h2 id="overview-heading" className="text-lg font-semibold">Knowledge library status</h2>
              <p className="mt-1 text-sm text-muted-foreground">No clinical evidence is included until a licensed source and its document version are approved.</p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard title="Sources" value={sources.length} icon={<BookOpenCheck className="h-4 w-4" aria-hidden="true" />} />
              <MetricCard title="Documents" value={documents.length} icon={<FileText className="h-4 w-4" aria-hidden="true" />} />
              <MetricCard title="Approved documents" value={approvedDocuments} icon={<Check className="h-4 w-4" aria-hidden="true" />} />
              <MetricCard title="Pending reviews" value={pendingReviews} icon={<FlaskConical className="h-4 w-4" aria-hidden="true" />} />
            </div>
            <Card className="border-primary/20 bg-primary/[0.03]">
              <CardContent className="flex gap-3 p-5">
                <LockKeyhole className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden="true" />
                <div className="space-y-1">
                  <p className="font-medium">Private and not yet connected to clinical answers</p>
                  <p className="text-sm text-muted-foreground">PDF processing, text extraction, semantic search, and AI retrieval are later phases. Approving a record here does not currently change consultation results.</p>
                </div>
              </CardContent>
            </Card>
            <div className="grid gap-4 lg:grid-cols-2">
              <Card>
                <CardHeader><CardTitle className="text-base">Recent uploads</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {versions.slice(0, 5).map((version) => {
                    const document = documents.find((item) => item.id === version.document_id);
                    return <div key={version.id} className="flex items-center justify-between gap-3 border-b border-border/60 pb-3 last:border-0 last:pb-0">
                      <div className="min-w-0"><p className="truncate text-sm font-medium">{document?.title || "Document"}</p><p className="text-xs text-muted-foreground">Version {version.version_label} · {dateLabel(version.uploaded_at)}</p></div>
                      <StatusBadge status={version.review_status} />
                    </div>;
                  })}
                  {versions.length === 0 && <p className="text-sm text-muted-foreground">No PDFs have been uploaded yet.</p>}
                </CardContent>
              </Card>
              <Card>
                <CardHeader><CardTitle className="text-base">Processing status</CardTitle></CardHeader>
                <CardContent className="space-y-2 text-sm">
                  <p className="text-muted-foreground">PDF extraction and indexing are not active in this phase.</p>
                  <p>Queued jobs: {data.jobs.filter((job) => job.status === "queued").length}</p>
                  <p>Failed jobs: {failedJobs}</p>
                  <p className="text-xs text-muted-foreground">No processing jobs are started by upload or approval.</p>
                </CardContent>
              </Card>
            </div>
          </section>
        )}

        {tab === "sources" && (
          <section className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(320px,0.85fr)]" aria-labelledby="sources-heading">
            <div className="space-y-4">
              <div><h2 id="sources-heading" className="text-lg font-semibold">Source catalogue</h2><p className="mt-1 text-sm text-muted-foreground">Record publisher, licence, provenance, and review status before attaching documents.</p></div>
              <Input aria-label="Search sources" placeholder="Search sources, publishers, licences…" value={search} onChange={(event) => setSearch(event.target.value)} />
              <div className="space-y-3">
                {filteredSources.map((source) => (
                  <Card key={source.id}>
                    <CardContent className="space-y-3 p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0"><h3 className="font-semibold">{source.name}</h3><p className="text-sm text-muted-foreground">{source.publisher || "Publisher not specified"}</p></div>
                        <StatusBadge status={source.review_status} />
                      </div>
                      <div className="grid gap-2 text-sm sm:grid-cols-2">
                        <p><span className="text-muted-foreground">Specialty: </span>{specialties.find((item) => item.specialty_id === source.specialty_id)?.name || "General / multiple"}</p>
                        <p><span className="text-muted-foreground">Added: </span>{dateLabel(source.created_at)}</p>
                        <p className="sm:col-span-2"><span className="text-muted-foreground">Licence: </span>{source.license_information}</p>
                        {source.source_url && <p className="break-all text-xs text-muted-foreground sm:col-span-2">{source.source_url}</p>}
                        {source.review_notes && <p className="sm:col-span-2"><span className="text-muted-foreground">Review note: </span>{source.review_notes}</p>}
                      </div>
                      {source.review_status === "pending" && <div className="flex flex-wrap gap-2 border-t border-border/60 pt-3">
                        <Button type="button" size="sm" onClick={() => reviewMutation.mutate({ action: "review_source", source_id: source.id, decision: "approved" })} disabled={reviewMutation.isPending}>
                          <Check className="mr-1.5 h-4 w-4" aria-hidden="true" /> Approve source
                        </Button>
                        <Button type="button" size="sm" variant="outline" onClick={() => reviewMutation.mutate({ action: "review_source", source_id: source.id, decision: "rejected", review_notes: "Source rejected during administrator review." })} disabled={reviewMutation.isPending}>
                          <X className="mr-1.5 h-4 w-4" aria-hidden="true" /> Reject
                        </Button>
                      </div>}
                    </CardContent>
                  </Card>
                ))}
                {filteredSources.length === 0 && <EmptyCard text={sources.length === 0 ? "No sources yet. Add a source and document its licence before uploading references." : "No sources match your search."} />}
              </div>
            </div>
            <Card className="h-fit">
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Plus className="h-4 w-4 text-primary" aria-hidden="true" /> Add a source</CardTitle></CardHeader>
              <CardContent>
                <form className="space-y-4" onSubmit={submitSource}>
                  <Field label="Source name" htmlFor="source-name"><Input id="source-name" maxLength={200} required value={sourceForm.name} onChange={(event) => setSourceForm({ ...sourceForm, name: event.target.value })} placeholder="e.g. National clinical guideline" /></Field>
                  <Field label="Author / publisher" htmlFor="source-publisher"><Input id="source-publisher" maxLength={200} value={sourceForm.publisher} onChange={(event) => setSourceForm({ ...sourceForm, publisher: event.target.value })} /></Field>
                  <Field label="Source URL (HTTPS)" htmlFor="source-url"><Input id="source-url" type="url" maxLength={2048} value={sourceForm.source_url} onChange={(event) => setSourceForm({ ...sourceForm, source_url: event.target.value })} placeholder="https://" /></Field>
                  <Field label="Licence / terms" htmlFor="source-license"><Textarea id="source-license" required maxLength={3000} value={sourceForm.license_information} onChange={(event) => setSourceForm({ ...sourceForm, license_information: event.target.value })} rows={3} placeholder="Describe the rights or terms reviewed" /></Field>
                  <Field label="Primary specialty (optional)" htmlFor="source-specialty"><select id="source-specialty" className={SelectClass()} value={sourceForm.specialty_id} onChange={(event) => setSourceForm({ ...sourceForm, specialty_id: event.target.value })}><option value="">General / multiple</option>{specialties.map((item) => <option key={item.specialty_id} value={item.specialty_id}>{item.name}</option>)}</select></Field>
                  <Field label="Provenance notes" htmlFor="source-notes"><Textarea id="source-notes" maxLength={3000} value={sourceForm.provenance_notes} onChange={(event) => setSourceForm({ ...sourceForm, provenance_notes: event.target.value })} rows={3} /></Field>
                  <Button className="w-full" type="submit" disabled={sourceMutation.isPending}>{sourceMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Plus className="mr-2 h-4 w-4" aria-hidden="true" />}Save source for review</Button>
                </form>
              </CardContent>
            </Card>
          </section>
        )}

        {tab === "documents" && (
          <section className="space-y-6" aria-labelledby="documents-heading">
            <div><h2 id="documents-heading" className="text-lg font-semibold">Documents and versions</h2><p className="mt-1 text-sm text-muted-foreground">Each PDF is stored privately. New uploads create a separate version and enter the pending review queue.</p></div>
            <Input aria-label="Search medical documents" placeholder="Search titles, authors, sources, specialties…" value={search} onChange={(event) => setSearch(event.target.value)} />
            <Card>
              <CardHeader><CardTitle className="flex items-center gap-2 text-base"><FilePlus2 className="h-4 w-4 text-primary" aria-hidden="true" /> Add a medical document</CardTitle></CardHeader>
              <CardContent>
                <form onSubmit={submitDocument} className="space-y-5">
                  <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                    <Field label="Title" htmlFor="document-title"><Input id="document-title" required minLength={3} maxLength={240} value={documentForm.title} onChange={(event) => setDocumentForm({ ...documentForm, title: event.target.value })} /></Field>
                    <Field label="Document type" htmlFor="document-type"><select id="document-type" className={SelectClass()} value={documentForm.document_type} onChange={(event) => setDocumentForm({ ...documentForm, document_type: event.target.value as DocumentForm["document_type"] })}><option value="clinical_guideline">Clinical guideline</option><option value="research">Medical research</option><option value="drug_reference">Drug reference</option><option value="verified_case">Verified clinical case</option></select></Field>
                    <Field label="Specialty" htmlFor="document-specialty"><select id="document-specialty" required className={SelectClass()} value={documentForm.specialty_id} onChange={(event) => setDocumentForm({ ...documentForm, specialty_id: event.target.value })}><option value="">Select specialty</option>{specialties.map((item) => <option key={item.specialty_id} value={item.specialty_id}>{item.name}</option>)}</select></Field>
                    <Field label="Source / licence record" htmlFor="document-source"><select id="document-source" required className={SelectClass()} value={documentForm.source_id} onChange={(event) => {
                      const source = sourcesById.get(event.target.value);
                      setDocumentForm({ ...documentForm, source_id: event.target.value, source_url: source?.source_url || documentForm.source_url, license_information: source?.license_information || documentForm.license_information });
                    }}><option value="">Select a source</option>{sources.filter((source) => source.review_status !== "rejected").map((source) => <option key={source.id} value={source.id}>{source.name} · {statusLabel(source.review_status)}</option>)}</select></Field>
                    <Field label="Author / publisher" htmlFor="document-author"><Input id="document-author" maxLength={240} value={documentForm.author_publisher} onChange={(event) => setDocumentForm({ ...documentForm, author_publisher: event.target.value })} /></Field>
                    <Field label="Publication date" htmlFor="document-publication"><Input id="document-publication" type="date" value={documentForm.publication_date} onChange={(event) => setDocumentForm({ ...documentForm, publication_date: event.target.value })} /></Field>
                    <Field label="Source URL (HTTPS)" htmlFor="document-url"><Input id="document-url" type="url" maxLength={2048} value={documentForm.source_url} onChange={(event) => setDocumentForm({ ...documentForm, source_url: event.target.value })} placeholder="https://" /></Field>
                    <Field label="Review due date" htmlFor="document-review-date"><Input id="document-review-date" type="date" value={documentForm.review_due_date} onChange={(event) => setDocumentForm({ ...documentForm, review_due_date: event.target.value })} /></Field>
                    <Field label="Expiry date (optional)" htmlFor="document-expiry"><Input id="document-expiry" type="date" value={documentForm.expires_at} onChange={(event) => setDocumentForm({ ...documentForm, expires_at: event.target.value })} /></Field>
                    <Field label="Version label" htmlFor="document-version"><Input id="document-version" required maxLength={40} value={documentForm.version_label} onChange={(event) => setDocumentForm({ ...documentForm, version_label: event.target.value })} placeholder="e.g. 2026 edition" /></Field>
                    <Field label="Licence information" htmlFor="document-license"><Input id="document-license" required maxLength={3000} value={documentForm.license_information} onChange={(event) => setDocumentForm({ ...documentForm, license_information: event.target.value })} /></Field>
                    {documentForm.document_type === "verified_case" && <div className="flex flex-col gap-3 rounded-lg border border-border bg-muted/20 p-3 md:col-span-2 xl:col-span-3">
                      <p className="text-sm font-medium">Verified case safeguards</p>
                      <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={documentForm.deidentified} onChange={(event) => setDocumentForm({ ...documentForm, deidentified: event.target.checked })} className="mt-1 accent-primary" /><span>The case is de-identified and contains no patient-identifying information.</span></label>
                      <label className="flex items-start gap-2 text-sm"><input type="checkbox" required checked={documentForm.rights_reviewed} onChange={(event) => setDocumentForm({ ...documentForm, rights_reviewed: event.target.checked })} className="mt-1 accent-primary" /><span>Rights and permission to use this case have been reviewed.</span></label>
                    </div>}
                    <Field label="PDF file (max 25 MB)" htmlFor="document-file"><Input key={documentFileKey} id="document-file" type="file" accept=".pdf,application/pdf" required onChange={(event) => setDocumentFile(event.target.files?.[0] ?? null)} className="file:mr-3 file:rounded-md file:border-0 file:bg-primary/10 file:px-3 file:py-1 file:text-sm file:font-medium file:text-primary" /></Field>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-4">
                    <p className="text-xs text-muted-foreground">Uploads start as pending. The source must be approved before a document version can be approved.</p>
                    <Button type="submit" disabled={uploadMutation.isPending || sources.length === 0}>{uploadMutation.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : <Upload className="mr-2 h-4 w-4" aria-hidden="true" />}Upload for review</Button>
                  </div>
                </form>
              </CardContent>
            </Card>

            <div className="space-y-4">
              {filteredDocuments.map((document) => {
                const source = sourcesById.get(document.source_id || "");
                const documentVersions = versionsByDocument.get(document.id) ?? [];
                return <Card key={document.id}>
                  <CardContent className="space-y-4 p-4 sm:p-5">
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div className="space-y-1">
                        <h3 className="font-semibold">{document.title}</h3>
                        <p className="text-sm text-muted-foreground">{documentTypeLabel(document.document_type)} · {specialties.find((item) => item.specialty_id === document.specialty_id)?.name || document.specialty_id}</p>
                        <p className="text-xs text-muted-foreground">Source: {source?.name || "Not linked"} · Added {dateLabel(document.created_at)}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Button type="button" size="sm" variant="outline" onClick={() => { setVersionDocumentId(versionDocumentId === document.id ? null : document.id); setVersionLabel(`v${documentVersions.length + 1}`); setVersionFile(null); }}>
                          <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" /> Add version
                        </Button>
                      </div>
                    </div>
                    <div className="grid gap-2 text-sm sm:grid-cols-3">
                      <p><span className="text-muted-foreground">Publisher: </span>{document.author_publisher || "—"}</p>
                      <p><span className="text-muted-foreground">Published: </span>{dateLabel(document.publication_date)}</p>
                      <p><span className="text-muted-foreground">Review due: </span>{dateLabel(document.review_due_date)}</p>
                      <p><span className="text-muted-foreground">Expires: </span>{dateLabel(document.expires_at)}</p>
                    </div>
                    {document.source_url && <p className="break-all text-xs text-muted-foreground">{document.source_url}</p>}
                    <p className="text-xs text-muted-foreground"><span className="font-medium text-foreground">Licence: </span>{document.license_information}</p>
                    {documentVersions.length > 0 ? <div className="space-y-2 border-t border-border/60 pt-3">
                      {documentVersions.map((version) => (
                        <div key={version.id} className="flex flex-col justify-between gap-3 rounded-lg bg-muted/30 p-3 sm:flex-row sm:items-center">
                          <div className="flex items-center gap-3">
                            <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                            <div><p className="text-sm font-medium">Version {version.version_label}</p><p className="text-xs text-muted-foreground">Uploaded {dateLabel(version.uploaded_at)}{version.reviewed_at ? ` · Reviewed ${dateLabel(version.reviewed_at)}` : ""}</p></div>
                            <StatusBadge status={version.review_status} />
                          </div>
                          {version.review_status === "pending" && <div className="flex gap-2 sm:justify-end">
                            <Button type="button" size="sm" onClick={() => reviewMutation.mutate({ action: "review_version", version_id: version.id, decision: "approved" })} disabled={reviewMutation.isPending || !canReviewVersion(source?.review_status, version.review_status) || !canApproveVerifiedCase(document.document_type, document.deidentified, document.rights_reviewed)}>
                              <Check className="mr-1 h-4 w-4" aria-hidden="true" /> Approve
                            </Button>
                            <Button type="button" size="sm" variant="outline" onClick={() => reviewMutation.mutate({ action: "review_version", version_id: version.id, decision: "rejected", review_notes: "Document rejected during administrator review." })} disabled={reviewMutation.isPending}>
                              <X className="mr-1 h-4 w-4" aria-hidden="true" /> Reject
                            </Button>
                          </div>}
                        </div>
                      ))}
                      {source?.review_status !== "approved" && <p className="text-xs text-muted-foreground">Approve the linked source first; document approval remains blocked until then.</p>}
                    </div> : <p className="border-t border-border/60 pt-3 text-sm text-muted-foreground">No versions recorded.</p>}
                    {versionDocumentId === document.id && <form onSubmit={submitVersion} className="grid gap-3 rounded-lg border border-border bg-card/70 p-4 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
                      <Field label="Version label" htmlFor={`version-label-${document.id}`}><Input id={`version-label-${document.id}`} required maxLength={40} value={versionLabel} onChange={(event) => setVersionLabel(event.target.value)} /></Field>
                      <Field label="PDF file (max 25 MB)" htmlFor={`version-file-${document.id}`}><Input key={versionFileKey} id={`version-file-${document.id}`} type="file" accept=".pdf,application/pdf" required onChange={(event) => setVersionFile(event.target.files?.[0] ?? null)} className="file:mr-3 file:rounded-md file:border-0 file:bg-primary/10 file:px-3 file:py-1 file:text-sm file:font-medium file:text-primary" /></Field>
                      <Button type="submit" disabled={uploadMutation.isPending}>{uploadMutation.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-label="Uploading" /> : <Upload className="mr-2 h-4 w-4" aria-hidden="true" />}Upload version</Button>
                    </form>}
                  </CardContent>
                </Card>;
              })}
              {filteredDocuments.length === 0 && <EmptyCard text={documents.length === 0 ? "No medical documents yet. Add a source first, then upload a licensed PDF." : "No documents match your search."} />}
            </div>
          </section>
        )}

        <footer className="border-t border-border/60 pt-4 text-xs text-muted-foreground">
          <p>Knowledge content stays separate from identifiable patient consultation records. No patient information should be uploaded here.</p>
          <p className="mt-1">{data.jobs.filter((job) => job.status === "failed").length} failed processing jobs · PDF processing and clinical retrieval are not enabled in this phase.</p>
        </footer>
      </div>
      <AppFooter />
    </main>
  );
}

function MetricCard({ title, value, icon }: { title: string; value: number; icon: React.ReactNode }) {
  return <Card><CardHeader className="flex-row items-center justify-between space-y-0 pb-2"><CardTitle className="text-sm font-medium text-muted-foreground">{title}</CardTitle><span className="text-primary">{icon}</span></CardHeader><CardContent><p className="text-2xl font-bold">{value}</p></CardContent></Card>;
}

function StatusBadge({ status }: { status: ReviewStatus }) {
  return <Badge variant={statusVariant(status)} className="shrink-0 capitalize">{statusLabel(status)}</Badge>;
}

function EmptyCard({ text }: { text: string }) {
  return <Card><CardContent className="flex items-center gap-3 p-5 text-sm text-muted-foreground"><BookOpenCheck className="h-5 w-5 shrink-0 text-primary" aria-hidden="true" />{text}</CardContent></Card>;
}

function documentTypeLabel(type: MedicalDocument["document_type"]) {
  const labels: Record<MedicalDocument["document_type"], string> = {
    clinical_guideline: "Clinical guideline",
    research: "Medical research",
    drug_reference: "Drug reference",
    verified_case: "Verified clinical case",
  };
  return labels[type];
}