import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, FileImage, FilePlus2, ImagePlus, Loader2, ScanLine, ShieldCheck, Trash2, UploadCloud } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { useTrialStatus, isFeatureLocked } from "@/hooks/useTrialStatus";
import type { Language, Patient } from "@/types/clinical";
import TrialBanner from "@/components/TrialBanner";
import FeatureGate from "@/components/FeatureGate";
import PatientSelector from "@/components/PatientSelector";
import ConsentCheckbox from "@/components/ConsentCheckbox";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  approveRadiologyReport,
  createRadiologyReport,
  deleteRadiologyReport,
  generateRadiologyReport,
  getRadiologyReport,
  listRadiologyReports,
  prepareRadiologyUploads,
  saveRadiologyReport,
  uploadRadiologyFile,
} from "@/features/radiology/api";
import { convertDicomFirstFrame } from "@/features/radiology/dicom";
import { extractDicomZip, isDicomZip } from "@/features/radiology/archive";
import {
  emptyRadiologyReport,
  MAX_RADIOLOGY_IMAGES,
  radiologyFileKind,
  safeRadiologyReportData,
  validateRadiologyFile,
} from "@/features/radiology/report";
import { getRadiologyTemplate, RADIOLOGY_TEMPLATES } from "@/features/radiology/templates";
import type {
  PendingRadiologyFile,
  RadiologyDetailLevel,
  RadiologyLanguage,
  RadiologyModality,
  RadiologyReport,
  RadiologyReportBundle,
  RadiologyReportData,
  RadiologyReportImage,
  RadiologyReportVersion,
} from "@/features/radiology/types";
import { RadiologyHistory } from "@/components/radiology/RadiologyHistory";
import { RadiologyReportEditor } from "@/components/radiology/RadiologyReportEditor";

interface Props { language: Language }

export default function RadiologyReportsPage({ language }: Props) {
  const { toast } = useToast();
  const trial = useTrialStatus();
  const fileInput = useRef<HTMLInputElement>(null);
  const pendingFilesRef = useRef<PendingRadiologyFile[]>([]);
  const [history, setHistory] = useState<RadiologyReport[]>([]);
  const [selectedPatient, setSelectedPatient] = useState<Patient | null>(null);
  const [consent, setConsent] = useState(false);
  const [modality, setModality] = useState<RadiologyModality>("X-ray");
  const [templateId, setTemplateId] = useState("chest-xray");
  const [bodyPart, setBodyPart] = useState("Chest");
  const [examinationType, setExaminationType] = useState("Chest radiograph");
  const [viewSequence, setViewSequence] = useState("PA");
  const [age, setAge] = useState("");
  const [sex, setSex] = useState("");
  const [indication, setIndication] = useState("");
  const [comparison, setComparison] = useState("");
  const [detailLevel, setDetailLevel] = useState<RadiologyDetailLevel>("concise");
  const [reportLanguage, setReportLanguage] = useState<RadiologyLanguage>(language === "hi" ? "hi" : "en");
  const [pendingFiles, setPendingFiles] = useState<PendingRadiologyFile[]>([]);
  const [processingFiles, setProcessingFiles] = useState(false);
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState<"save" | "generate" | "approve" | null>(null);
  const [currentReport, setCurrentReport] = useState<RadiologyReport | null>(null);
  const [reportData, setReportData] = useState<RadiologyReportData>(() => emptyRadiologyReport("chest-xray"));
  const [images, setImages] = useState<RadiologyReportImage[]>([]);
  const [versions, setVersions] = useState<RadiologyReportVersion[]>([]);
  const [opening, setOpening] = useState(false);

  const template = getRadiologyTemplate(templateId);
  const visibleTemplates = useMemo(() => RADIOLOGY_TEMPLATES.filter((item) => item.modality === modality), [modality]);

  const refreshHistory = useCallback(async () => {
    try {
      const result = await listRadiologyReports();
      setHistory(result.reports);
    } catch (error) {
      toast({ title: "History unavailable", description: error instanceof Error ? error.message : "Could not load reports", variant: "destructive" });
    }
  }, [toast]);

  useEffect(() => { void refreshHistory(); }, [refreshHistory]);
  useEffect(() => { pendingFilesRef.current = pendingFiles; }, [pendingFiles]);
  useEffect(() => () => pendingFilesRef.current.forEach((item) => URL.revokeObjectURL(item.previewUrl)), []);

  const applyBundle = useCallback((bundle: RadiologyReportBundle) => {
    setCurrentReport(bundle.report);
    setReportData(safeRadiologyReportData(bundle.report.report_data, bundle.report.template_id));
    setImages(bundle.images);
    setVersions(bundle.versions);
  }, []);

  const chooseModality = (value: RadiologyModality) => {
    const next = RADIOLOGY_TEMPLATES.find((item) => item.modality === value) ?? getRadiologyTemplate("other");
    setModality(value);
    setTemplateId(next.id);
    setBodyPart(next.bodyPart);
    setExaminationType(next.examinationType);
    setViewSequence(next.views[0]);
  };

  const chooseTemplate = (id: string) => {
    const next = getRadiologyTemplate(id);
    setTemplateId(next.id);
    setModality(next.modality);
    setBodyPart(next.bodyPart);
    setExaminationType(next.examinationType);
    setViewSequence(next.views[0]);
  };

  const selectPatient = (patient: Patient | null) => {
    setSelectedPatient(patient);
    if (patient) {
      if (!age && patient.age !== null && patient.age !== undefined) setAge(String(patient.age));
      if (!sex && patient.gender) {
        const normalisedGender = patient.gender.charAt(0).toUpperCase() + patient.gender.slice(1).toLowerCase();
        if (["Female", "Male", "Other"].includes(normalisedGender)) setSex(normalisedGender);
      }
    }
  };

  const addFiles = async (files: File[]) => {
    if (!files.length) return;
    setProcessingFiles(true);
    const candidates: { file: File; analysisNote: string }[] = [];
    try {
      for (const file of files) {
        const remaining = MAX_RADIOLOGY_IMAGES - pendingFiles.length - candidates.length;
        if (remaining <= 0) {
          toast({ title: `Maximum ${MAX_RADIOLOGY_IMAGES} analysed images`, variant: "destructive" });
          break;
        }
        try {
          if (isDicomZip(file)) {
            const extracted = await extractDicomZip(file, remaining);
            candidates.push(...extracted.files);
            if (extracted.omittedCount > 0) {
              toast({ title: `${extracted.omittedCount} DICOM files were not selected`, description: extracted.selectionNote });
            }
          } else {
            candidates.push({ file, analysisNote: "" });
          }
        } catch (error) {
          toast({ title: `Could not add ${file.name}`, description: error instanceof Error ? error.message : "Unsupported ZIP archive", variant: "destructive" });
        }
      }

      for (const candidate of candidates) {
        const { file, analysisNote } = candidate;
        try {
          const validationError = await validateRadiologyFile(file);
          if (validationError) throw new Error(validationError);
          let renderedBlob: Blob | null = null;
          let conversionNote = analysisNote;
          if (radiologyFileKind(file) === "dicom") {
            const converted = await convertDicomFirstFrame(file);
            renderedBlob = converted.blob;
            conversionNote = [analysisNote, converted.note].filter(Boolean).join(" ");
          }
          const previewUrl = URL.createObjectURL(renderedBlob ?? file);
          setPendingFiles((current) => [...current, {
            localId: crypto.randomUUID(),
            file: file.type === "application/dicom" || file.name.toLowerCase().endsWith(".dcm") ? new File([file], file.name, { type: "application/dicom" }) : file,
            renderedBlob,
            previewUrl,
            conversionNote,
          }]);
        } catch (error) {
          toast({ title: `Could not add ${file.name}`, description: error instanceof Error ? error.message : "Unsupported image", variant: "destructive" });
        }
      }
    } finally {
      setProcessingFiles(false);
    }
  };

  const resetStudy = () => {
    pendingFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));
    setCurrentReport(null);
    setImages([]);
    setVersions([]);
    setPendingFiles([]);
    setSelectedPatient(null);
    setConsent(false);
    setIndication("");
    setComparison("");
    setReportData(emptyRadiologyReport(templateId));
  };

  const generate = async () => {
    if (currentReport) {
      setBusy("generate");
      try {
        const bundle = await generateRadiologyReport(currentReport.id);
        applyBundle(bundle);
        await refreshHistory();
        toast({ title: "Report regenerated", description: "A new AI version was added to the report history." });
      } catch (error) {
        toast({ title: "Generation failed", description: error instanceof Error ? error.message : "Please try again", variant: "destructive" });
      } finally { setBusy(null); }
      return;
    }
    if (!selectedPatient || !consent) {
      toast({ title: "Patient and consent required", description: "Select a patient and confirm consent before uploading.", variant: "destructive" });
      return;
    }
    if (!pendingFiles.length) {
      toast({ title: "Add at least one image", variant: "destructive" });
      return;
    }
    const numericAge = age.trim() ? Number(age) : null;
    if (numericAge !== null && (!Number.isInteger(numericAge) || numericAge < 0 || numericAge > 120)) {
      toast({ title: "Enter a valid age from 0 to 120", variant: "destructive" });
      return;
    }
    setCreating(true);
    let createdId = "";
    try {
      const { report } = await createRadiologyReport({
        patient_id: selectedPatient.id,
        consent: true,
        template_id: templateId,
        modality,
        body_part: bodyPart,
        examination_type: examinationType,
        view_sequence: viewSequence,
        patient_age: numericAge,
        patient_sex: sex,
        clinical_indication: indication,
        comparison,
        detail_level: detailLevel,
        language: reportLanguage,
      });
      createdId = report.id;
      const { uploads } = await prepareRadiologyUploads(report.id, pendingFiles.map((item) => ({
        original_name: item.file.name,
        mime_type: item.file.type,
        size_bytes: item.file.size,
        rendered_size: item.renderedBlob?.size ?? null,
        analysis_note: item.conversionNote,
      })));
      for (let index = 0; index < uploads.length; index += 1) {
        const upload = uploads[index];
        const pending = pendingFiles[index];
        await uploadRadiologyFile(upload.storage_path, upload.upload_token, pending.file, pending.file.type);
        if (upload.rendered_storage_path && upload.rendered_upload_token && pending.renderedBlob) {
          await uploadRadiologyFile(upload.rendered_storage_path, upload.rendered_upload_token, pending.renderedBlob, "image/png");
        }
      }
      const bundle = await generateRadiologyReport(report.id);
      applyBundle(bundle);
      await refreshHistory();
      toast({ title: "Preliminary report generated", description: "Review every observation and interpretation before approval." });
    } catch (error) {
      if (createdId) {
        try { applyBundle(await getRadiologyReport(createdId)); } catch { /* Preserve the original error. */ }
      }
      toast({ title: "Could not generate report", description: error instanceof Error ? error.message : "Please try again", variant: "destructive" });
    } finally { setCreating(false); }
  };

  const openReport = async (id: string) => {
    setOpening(true);
    try {
      const bundle = await getRadiologyReport(id);
      pendingFiles.forEach((item) => URL.revokeObjectURL(item.previewUrl));
      setPendingFiles([]);
      applyBundle(bundle);
    } catch (error) {
      toast({ title: "Could not open report", description: error instanceof Error ? error.message : "Please try again", variant: "destructive" });
    } finally { setOpening(false); }
  };

  const save = async () => {
    if (!currentReport) return;
    setBusy("save");
    try {
      applyBundle(await saveRadiologyReport(currentReport.id, reportData));
      await refreshHistory();
      toast({ title: "Report saved", description: "Your edits were added as a new doctor version. Review and approve it again." });
    } catch (error) { toast({ title: "Save failed", description: error instanceof Error ? error.message : "Please try again", variant: "destructive" }); }
    finally { setBusy(null); }
  };

  const deleteCurrent = async () => {
    if (!currentReport) return;
    setBusy("save");
    try {
      await deleteRadiologyReport(currentReport.id);
      resetStudy();
      await refreshHistory();
      toast({ title: "Report deleted", description: "The report and its private images were removed." });
    } catch (error) { toast({ title: "Delete failed", description: error instanceof Error ? error.message : "Please try again", variant: "destructive" }); }
    finally { setBusy(null); }
  };

  const approve = async () => {
    if (!currentReport) return;
    setBusy("approve");
    try {
      applyBundle(await approveRadiologyReport(currentReport.id, reportData));
      await refreshHistory();
      toast({ title: "Reviewed report approved", description: "The approval and report version were saved." });
    } catch (error) { toast({ title: "Approval failed", description: error instanceof Error ? error.message : "Please try again", variant: "destructive" }); }
    finally { setBusy(null); }
  };

  if (isFeatureLocked(trial)) {
    return <div className="container px-4 py-4 space-y-4"><TrialBanner trial={trial} /><FeatureGate featureName="AI Radiology Report Generator" /></div>;
  }

  return (
    <div className="container px-4 py-4 md:py-6 space-y-4">
      <TrialBanner trial={trial} />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2"><ScanLine className="h-6 w-6 text-primary" /><h1 className="text-2xl font-bold">AI Radiology Report Generator</h1></div>
          <p className="text-sm text-muted-foreground mt-1">Image-grounded, structured preliminary reports with doctor review and version history.</p>
        </div>
        {currentReport && <Button variant="outline" onClick={resetStudy}><FilePlus2 className="h-4 w-4 mr-2" />New study</Button>}
      </div>
      <div className="flex items-center gap-2 text-xs text-muted-foreground"><ShieldCheck className="h-4 w-4 text-primary" />Private image storage · Authenticated history · Qualified specialist review required</div>

      {!currentReport ? (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
          <Card className="glass-card">
            <CardHeader><CardTitle>Examination details</CardTitle><CardDescription>Select a specialised template, then complete the available clinical context.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <PatientSelector selectedPatient={selectedPatient} onSelect={selectPatient} />
              <ConsentCheckbox checked={consent} onChange={setConsent} />
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2"><Label>Imaging modality</Label><Select value={modality} onValueChange={(value) => chooseModality(value as RadiologyModality)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{["X-ray", "CT", "MRI", "Other"].map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
                <div className="space-y-2"><Label>Reporting template</Label><Select value={templateId} onValueChange={chooseTemplate}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{visibleTemplates.map((item) => <SelectItem key={item.id} value={item.id}>{item.name}</SelectItem>)}</SelectContent></Select></div>
                <div className="space-y-2"><Label>Body part</Label><Input value={bodyPart} onChange={(event) => setBodyPart(event.target.value)} /></div>
                <div className="space-y-2"><Label>Examination type</Label><Input value={examinationType} onChange={(event) => setExaminationType(event.target.value)} /></div>
                <div className="space-y-2"><Label>View or sequence</Label><Select value={viewSequence} onValueChange={setViewSequence}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent>{template.views.map((view) => <SelectItem key={view} value={view}>{view}</SelectItem>)}</SelectContent></Select></div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-2"><Label>Age (optional)</Label><Input type="number" min="0" max="120" value={age} onChange={(event) => setAge(event.target.value)} /></div>
                  <div className="space-y-2"><Label>Sex (optional)</Label><Select value={sex} onValueChange={setSex}><SelectTrigger><SelectValue placeholder="Select" /></SelectTrigger><SelectContent>{["Female", "Male", "Other"].map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent></Select></div>
                </div>
                <div className="space-y-2"><Label>Report detail</Label><Select value={detailLevel} onValueChange={(value) => setDetailLevel(value as RadiologyDetailLevel)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="concise">Concise</SelectItem><SelectItem value="detailed">Detailed</SelectItem></SelectContent></Select></div>
                <div className="space-y-2"><Label>Report language</Label><Select value={reportLanguage} onValueChange={(value) => setReportLanguage(value as RadiologyLanguage)}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="en">English</SelectItem><SelectItem value="hi">Hindi</SelectItem></SelectContent></Select></div>
              </div>
              <div className="space-y-2"><Label htmlFor="radiology-indication">Clinical indication (if provided)</Label><Textarea id="radiology-indication" value={indication} onChange={(event) => setIndication(event.target.value)} maxLength={2000} placeholder="Reason for examination" /></div>
              <div className="space-y-2"><Label htmlFor="radiology-comparison">Comparison with previous study (if provided)</Label><Textarea id="radiology-comparison" value={comparison} onChange={(event) => setComparison(event.target.value)} maxLength={2000} placeholder="Prior study date and relevant comparison details" /></div>
            </CardContent>
          </Card>

          <Card className="glass-card">
            <CardHeader><CardTitle>Medical images</CardTitle><CardDescription>Upload up to five JPG, PNG, WebP or DICOM files, or DICOM ZIP archives up to 100 MB.</CardDescription></CardHeader>
            <CardContent className="space-y-4">
              <button type="button" onClick={() => fileInput.current?.click()} onDragOver={(event) => event.preventDefault()} onDrop={(event) => { event.preventDefault(); void addFiles(Array.from(event.dataTransfer.files)); }} className="w-full rounded-xl border-2 border-dashed border-primary/40 bg-primary/5 p-8 text-center hover:bg-primary/10 transition-colors">
                {processingFiles ? <Loader2 className="h-8 w-8 mx-auto text-primary animate-spin" /> : <UploadCloud className="h-8 w-8 mx-auto text-primary" />}
                <span className="block font-medium mt-3">Drop images or a DICOM ZIP here</span>
                <span className="block text-xs text-muted-foreground mt-1">Uncompressed DICOM Part 10 · First frame per file · Five evenly spaced files from larger ZIP studies</span>
              </button>
              <input ref={fileInput} type="file" multiple accept=".dcm,.zip,application/dicom,application/zip,application/x-zip-compressed,image/jpeg,image/png,image/webp" className="hidden" onChange={(event) => { void addFiles(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
              {pendingFiles.length > 0 && <div className="grid grid-cols-2 md:grid-cols-3 gap-3">{pendingFiles.map((item) => (
                <div key={item.localId} className="relative rounded-lg border border-border/60 overflow-hidden bg-muted/20">
                  <img src={item.previewUrl} alt={item.file.name} className="h-32 w-full object-contain" />
                  <Button variant="destructive" size="icon" className="absolute right-1 top-1 h-7 w-7" onClick={() => { URL.revokeObjectURL(item.previewUrl); setPendingFiles((current) => current.filter((file) => file.localId !== item.localId)); }}><Trash2 className="h-3.5 w-3.5" /></Button>
                  <div className="p-2"><p className="text-xs truncate">{item.file.name}</p>{item.conversionNote && <p className="text-[10px] text-warning mt-1">{item.conversionNote}</p>}</div>
                </div>
              ))}</div>}
              <Alert><AlertTriangle className="h-4 w-4" /><AlertDescription>Selected images do not represent a complete CT or MRI study. Larger ZIP studies are limited to five evenly spaced files. Review the complete original diagnostic-quality study before clinical use.</AlertDescription></Alert>
              <Button className="w-full" size="lg" onClick={generate} disabled={creating || processingFiles}>{creating ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <ImagePlus className="h-4 w-4 mr-2" />}{creating ? "Uploading and analysing actual images…" : "Generate preliminary report"}</Button>
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4">
          <div className="xl:col-span-4 space-y-4">
            <Card className="glass-card">
              <CardHeader><CardTitle className="text-base flex items-center gap-2"><FileImage className="h-4 w-4 text-primary" />Study images</CardTitle><CardDescription>{currentReport.patient_name} · {currentReport.examination_type}</CardDescription></CardHeader>
              <CardContent className="grid grid-cols-2 gap-2">
                {images.map((image) => <a key={image.id} href={image.preview_url} target="_blank" rel="noreferrer" className="rounded-lg border border-border/60 overflow-hidden bg-muted/20"><img src={image.preview_url} alt={image.original_name} className="h-36 w-full object-contain" /><p className="p-2 text-[11px] truncate">{image.original_name}</p>{image.rendered_storage_path && <Badge className="m-2 mt-0" variant="outline">DICOM first frame</Badge>}</a>)}
              </CardContent>
            </Card>
            {currentReport.generation_error && <Alert variant="destructive"><AlertTriangle className="h-4 w-4" /><AlertTitle>Generation needs attention</AlertTitle><AlertDescription>{currentReport.generation_error}</AlertDescription></Alert>}
          </div>
          <div className="xl:col-span-8">
            {opening ? <div className="flex justify-center p-12"><Loader2 className="h-7 w-7 animate-spin text-primary" /></div> : <RadiologyReportEditor report={currentReport} data={reportData} patientName={currentReport.patient_name} versions={versions} busy={busy} onChange={setReportData} onSave={save} onRegenerate={generate} onApprove={approve} onDelete={deleteCurrent} onVersion={(version) => { setReportData(safeRadiologyReportData(version.report_data, currentReport.template_id)); toast({ title: `Viewing version ${version.version_number}`, description: "Save to restore this content as a new doctor version." }); }} />}
          </div>
        </div>
      )}
      <RadiologyHistory reports={history} activeId={currentReport?.id} onOpen={(id) => void openReport(id)} />
    </div>
  );
}
