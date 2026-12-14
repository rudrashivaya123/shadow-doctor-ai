export async function downloadRadiologyPdf(element: HTMLElement, examinationName: string) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas"), import("jspdf")]);
  const canvas = await html2canvas(element, { scale: 2, useCORS: true, logging: false });
  const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
  const pageWidth = 210;
  const pageHeight = 297;
  const margin = 10;
  const imageWidth = pageWidth - margin * 2;
  const usableHeight = pageHeight - margin * 2;
  const imageHeight = canvas.height * imageWidth / canvas.width;
  const image = canvas.toDataURL("image/png");
  let remaining = imageHeight;
  let position = margin;
  pdf.addImage(image, "PNG", margin, position, imageWidth, imageHeight, undefined, "FAST");
  remaining -= usableHeight;
  while (remaining > 0) {
    pdf.addPage();
    position = margin - (imageHeight - remaining);
    pdf.addImage(image, "PNG", margin, position, imageWidth, imageHeight, undefined, "FAST");
    remaining -= usableHeight;
  }
  const safeName = examinationName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "radiology-report";
  pdf.save(`${safeName}-${new Date().toISOString().slice(0, 10)}.pdf`);
}
