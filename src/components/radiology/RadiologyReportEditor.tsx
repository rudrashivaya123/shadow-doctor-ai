import { useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Clipboard, Download, FileCheck2, Loader2, Printer, RefreshCw, Save, Trash2 } from "lucide-react";
import { useToast } from "@/hooks/use-toast";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AI_RADIOLOGY_DISCLAIMER, buildRadiologyReportText } from "@/features/radiology/report";
import { downloadRadiologyPdf } from "@/features/radiology/export";
import type { RadiologyReport, RadiologyReportData, RadiologyReportVersion } from "@/features/radiology/types";
import { RadiologyPrintableReport } from "./RadiologyPrintableReport";

interface Props {
  report: RadiologyReport;
  data: RadiologyReportData;
  patientName?: string;
  versions: RadiologyReportVersion[];
  busy: "save" | "generate" | "approve" | null;
  onChange: (data: RadiologyReportData) => void;
  onSave: () => void;
  onRegenerate: () => void;
  onApprove: () => void;
  onDelete: () => void;
  onVersion: (version: RadiologyReportVersion) => void;
}

export function RadiologyReportEditor({ report, data, patientName, versions, busy, onChange, onSave, onRegenerate, onApprove, onDelete, onVersion }: Props) {
  const { toast } = useToast();
  const printRef = useRef<HTMLDivElement>(null);
  const [attested, setAttested] = useState(false);
  const [exporting, setExporting] = useState(false);
  useEffect(() => setAttested(false), [report.id, report.status]);

  const update = <K extends keyof RadiologyReportData>(key: K, value: RadiologyReportData[K]) => onChange({ ...data, [key]: value });
  const updateFinding = (index: number, key: "observations" | "interpretation", value: string) => {
    update("findings", data.findings.map((finding, findingIndex) => findingIndex === index ? { ...finding, [key]: value } : finding));
  };
  const copy = async () => {
    await navigator.clipboard.writeText(buildRadiologyReportText(report, data, patientName));
    toast({ title: "Report copied" });
  };
  const download = async () => {
    if (!printRef.current) return;
    setExporting(true);
    try { await downloadRadiologyPdf(printRef.current, data.examination_name); }
    catch { toast({ title: "PDF export failed", description: "Please try the Print option and choose Save as PDF.", variant: "destructive" }); }
    finally { setExporting(false); }
  };

  return (
    <div className="space-y-4">
      <Alert className="alert-warning">
        <AlertTriangle className="h-4 w-4" />
        <AlertTitle>Preliminary AI report</AlertTitle>
        <AlertDescription>{AI_RADIOLOGY_DISCLAIMER}</AlertDescription>
      </Alert>
      {data.critical_findings.length > 0 && (
        <Alert variant="destructive">
          <AlertTriangle className="h-4 w-4" />
          <AlertTitle>Potential critical findings — urgent human review</AlertTitle>
          <AlertDescription><ul className="list-disc pl-5 mt-2">{data.critical_findings.map((item, index) => <li key={index}>{item}</li>)}</ul></AlertDescription>
        </Alert>
      )}
      <Card className="glass-card">
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <CardTitle className="text-lg">Structured report editor</CardTitle>
            <div className="flex items-center gap-2">
              <Badge variant={report.status === "approved" ? "default" : "outline"} className="capitalize">{report.status}</Badge>
              {versions.length > 0 && (
                <Select onValueChange={(value) => { const version = versions.find((item) => item.id === value); if (version) onVersion(version); }}>
                  <SelectTrigger className="w-36"><SelectValue placeholder="View version" /></SelectTrigger>
                  <SelectContent>{versions.map((version) => <SelectItem key={version.id} value={version.id}>Version {version.version_number} · {version.source}</SelectItem>)}</SelectContent>
                </Select>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={copy}><Clipboard className="h-4 w-4 mr-2" />Copy</Button>
            <Button variant="outline" size="sm" onClick={download} disabled={exporting}>{exporting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Download className="h-4 w-4 mr-2" />}PDF</Button>
            <Button variant="outline" size="sm" onClick={() => window.print()}><Printer className="h-4 w-4 mr-2" />Print</Button>
            <Button variant="outline" size="sm" onClick={onSave} disabled={busy !== null}>{busy === "save" ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}Save</Button>
            <Button variant="outline" size="sm" onClick={onRegenerate} disabled={busy !== null}>{busy === "generate" ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <RefreshCw className="h-4 w-4 mr-2" />}Regenerate</Button>
            <Button variant="outline" size="sm" onClick={() => { if (window.confirm("Delete this report and its private images? This cannot be undone.")) onDelete(); }} disabled={busy !== null}><Trash2 className="h-4 w-4 mr-2" />Delete</Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label>Examination name</Label><Input value={data.examination_name} onChange={(event) => update("examination_name", event.target.value)} /></div>
            <div className="space-y-2"><Label>Quality assessment</Label><Input value={data.quality_assessment} onChange={(event) => update("quality_assessment", event.target.value)} placeholder="Adequacy, coverage and limitations" /></div>
          </div>
          <div className="space-y-2"><Label>Clinical indication</Label><Textarea value={data.clinical_indication} onChange={(event) => update("clinical_indication", event.target.value)} /></div>
          <div className="space-y-2"><Label>Technique</Label><Textarea value={data.technique} onChange={(event) => update("technique", event.target.value)} /></div>
          <div className="space-y-2"><Label>Comparison with previous study</Label><Textarea value={data.comparison} onChange={(event) => update("comparison", event.target.value)} placeholder="No previous study provided" /></div>
          <div className="space-y-4">
            <h3 className="font-semibold">Findings</h3>
            {data.findings.map((finding, index) => (
              <div key={`${finding.section}-${index}`} className="rounded-lg border border-border/60 p-4 space-y-3 bg-muted/20">
                <h4 className="font-medium text-primary">{finding.section}</h4>
                <div className="space-y-2"><Label>Image observations</Label><Textarea value={finding.observations} onChange={(event) => updateFinding(index, "observations", event.target.value)} className="min-h-24" /></div>
                <div className="space-y-2"><Label>Clinical interpretation</Label><Textarea value={finding.interpretation} onChange={(event) => updateFinding(index, "interpretation", event.target.value)} /></div>
              </div>
            ))}
          </div>
          <div className="space-y-2"><Label htmlFor="radiology-impression">Impression (one point per line)</Label><Textarea id="radiology-impression" className="min-h-28" value={data.impression.join("\n")} onChange={(event) => update("impression", event.target.value.split("\n"))} /></div>
          <div className="space-y-2"><Label>Recommendations (one point per line)</Label><Textarea value={data.recommendations.join("\n")} onChange={(event) => update("recommendations", event.target.value.split("\n"))} /></div>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label>Limitations (one per line)</Label><Textarea value={data.limitations.join("\n")} onChange={(event) => update("limitations", event.target.value.split("\n"))} /></div>
            <div className="space-y-2"><Label>Urgent review flags (one per line)</Label><Textarea value={data.critical_findings.join("\n")} onChange={(event) => update("critical_findings", event.target.value.split("\n"))} /></div>
          </div>
          <div className="rounded-lg border border-primary/40 bg-primary/5 p-4 space-y-3">
            <div className="flex items-start gap-3">
              <Checkbox id="radiology-attestation" checked={attested} onCheckedChange={(value) => setAttested(value === true)} className="mt-1" />
              <Label htmlFor="radiology-attestation" className="text-sm leading-relaxed cursor-pointer">I am a qualified medical professional. I have reviewed the images and corrected this preliminary report, and I accept responsibility for its clinical approval.</Label>
            </div>
            <Button onClick={onApprove} disabled={!attested || busy !== null}>{busy === "approve" ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : report.status === "approved" ? <CheckCircle2 className="h-4 w-4 mr-2" /> : <FileCheck2 className="h-4 w-4 mr-2" />}Approve reviewed report</Button>
          </div>
        </CardContent>
      </Card>
      <RadiologyPrintableReport ref={printRef} report={report} data={data} patientName={patientName} />
    </div>
  );
}
