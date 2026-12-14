import { forwardRef } from "react";
import { AI_RADIOLOGY_DISCLAIMER } from "@/features/radiology/report";
import type { RadiologyReport, RadiologyReportData } from "@/features/radiology/types";

interface Props {
  report: RadiologyReport;
  data: RadiologyReportData;
  patientName?: string;
}

const List = ({ items, empty }: { items: string[]; empty: string }) => items.length ? (
  <ol>{items.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ol>
) : <p>{empty}</p>;

export const RadiologyPrintableReport = forwardRef<HTMLDivElement, Props>(function RadiologyPrintableReport({ report, data, patientName }, ref) {
  return (
    <div ref={ref} className="radiology-print-sheet" aria-hidden="true">
      <header>
        <p className="print-brand">ShadowMD AI · Radiology</p>
        <h1>{data.examination_name}</h1>
        <p className="print-disclaimer">{AI_RADIOLOGY_DISCLAIMER}</p>
      </header>
      <section>
        <h2>Patient Information</h2>
        <div className="print-patient-grid">
          <p><strong>Name:</strong> {patientName || "Not named"}</p>
          <p><strong>Age:</strong> {report.patient_age ?? "Not provided"}</p>
          <p><strong>Sex:</strong> {report.patient_sex || "Not provided"}</p>
          <p><strong>View / sequence:</strong> {report.view_sequence || "Not provided"}</p>
        </div>
      </section>
      <section><h2>Examination Name</h2><p>{data.examination_name}</p></section>
      <section><h2>Clinical Indication</h2><p>{data.clinical_indication || "Not provided"}</p></section>
      <section><h2>Technique</h2><p>{data.technique}</p></section>
      <section><h2>Comparison with Previous Study</h2><p>{data.comparison || "No previous study provided for comparison"}</p></section>
      <section>
        <h2>Findings</h2>
        {data.findings.map((finding) => (
          <div className="print-finding" key={finding.section}>
            <h3>{finding.section}</h3>
            <p><strong>Observations:</strong> {finding.observations || "Not entered"}</p>
            <p><strong>Interpretation:</strong> {finding.interpretation || "Not entered"}</p>
          </div>
        ))}
      </section>
      <section><h2>Impression</h2><List items={data.impression} empty="No impression entered" /></section>
      <section><h2>Recommendations</h2><List items={data.recommendations} empty="No additional recommendations entered" /></section>
      <section><h2>Quality Assessment</h2><p>{data.quality_assessment || "Not assessed"}</p></section>
      <section><h2>Limitations</h2><List items={data.limitations} empty="No additional limitations entered" /></section>
      <section className="print-critical">
        <h2>Urgent Human Review Flags</h2>
        <List items={data.critical_findings} empty="No potential critical finding was identified by the AI; clinical review remains mandatory." />
      </section>
      <footer>
        <p>Qualified specialist review is required. This report is not independently signed or finalised by AI.</p>
        <p>Report ID: {report.id} · Created: {new Date(report.created_at).toLocaleString()}</p>
        {report.approved_at && <p>Approved by the reviewing doctor: {new Date(report.approved_at).toLocaleString()}</p>}
      </footer>
    </div>
  );
});
