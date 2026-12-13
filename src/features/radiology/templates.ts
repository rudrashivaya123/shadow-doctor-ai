import type { RadiologyModality } from "./types";

export interface RadiologyTemplate {
  id: string;
  name: string;
  modality: RadiologyModality;
  bodyPart: string;
  examinationType: string;
  views: string[];
  technique: string;
  findingSections: string[];
}

export const RADIOLOGY_TEMPLATES: RadiologyTemplate[] = [
  {
    id: "chest-xray",
    name: "Chest X-ray",
    modality: "X-ray",
    bodyPart: "Chest",
    examinationType: "Chest radiograph",
    views: ["PA", "AP", "Lateral", "AP and lateral", "Portable AP"],
    technique: "Chest radiograph of the stated projection. Inspiration, rotation and penetration are assessed before interpretation.",
    findingSections: ["Airways", "Lungs and pleura", "Heart and mediastinum", "Bones and soft tissues"],
  },
  {
    id: "xray-spine",
    name: "X-ray spine",
    modality: "X-ray",
    bodyPart: "Spine",
    examinationType: "Spine radiograph",
    views: ["AP and lateral", "Cervical spine", "Thoracic spine", "Lumbar spine", "Flexion-extension"],
    technique: "Radiographs of the stated spinal region and projections. Alignment and included structures are assessed within technical limitations.",
    findingSections: ["Alignment", "Vertebral bodies", "Disc spaces", "Posterior elements", "Soft tissues"],
  },
  {
    id: "xray-pelvis",
    name: "X-ray pelvis",
    modality: "X-ray",
    bodyPart: "Pelvis",
    examinationType: "Pelvic radiograph",
    views: ["AP", "Inlet", "Outlet", "Judet", "Lateral"],
    technique: "Pelvic radiograph of the stated projection, including the visualised pelvic ring, hips and proximal femora where shown.",
    findingSections: ["Pelvic ring and visualised bones", "Hip and sacroiliac joints", "Soft tissues"],
  },
  {
    id: "xray-abdomen",
    name: "X-ray abdomen",
    modality: "X-ray",
    bodyPart: "Abdomen",
    examinationType: "Abdominal radiograph",
    views: ["Supine", "Erect", "Left lateral decubitus", "Supine and erect"],
    technique: "Abdominal radiograph of the stated projection. Assessment is limited to structures visible on plain radiography.",
    findingSections: ["Bowel gas and calibre", "Organ outlines and calcifications", "Free gas where assessable", "Bones and soft tissues"],
  },
  {
    id: "xray-extremity",
    name: "X-ray extremities",
    modality: "X-ray",
    bodyPart: "Extremity",
    examinationType: "Extremity radiograph",
    views: ["AP and lateral", "AP", "Lateral", "Oblique", "Dedicated joint views"],
    technique: "Radiographs of the stated extremity and projections, including visualised bones, joints and soft tissues.",
    findingSections: ["Alignment", "Cortex and medullary bone", "Joints", "Soft tissues"],
  },
  {
    id: "ct-brain",
    name: "CT brain",
    modality: "CT",
    bodyPart: "Brain",
    examinationType: "Non-contrast CT brain",
    views: ["Axial", "Axial with coronal/sagittal reconstructions", "Contrast-enhanced", "Non-contrast"],
    technique: "CT brain images in the supplied planes and reconstructions. Contrast use is recorded only when explicitly provided or evident from reliable metadata.",
    findingSections: ["Brain parenchyma", "Ventricles and CSF spaces", "Extra-axial spaces and midline", "Skull and scalp"],
  },
  {
    id: "ct-chest",
    name: "CT chest",
    modality: "CT",
    bodyPart: "Chest",
    examinationType: "CT chest",
    views: ["Axial", "Axial with multiplanar reconstructions", "Contrast-enhanced", "HRCT"],
    technique: "CT chest images in the supplied planes and reconstructions. Vascular and contrast assessment is limited to the images supplied.",
    findingSections: ["Lungs and pleura", "Mediastinum and hila", "Heart and visualised vessels", "Bones and soft tissues"],
  },
  {
    id: "ct-abdomen-pelvis",
    name: "CT abdomen and pelvis",
    modality: "CT",
    bodyPart: "Abdomen and pelvis",
    examinationType: "CT abdomen and pelvis",
    views: ["Axial", "Axial with multiplanar reconstructions", "Contrast-enhanced", "Non-contrast"],
    technique: "CT abdomen and pelvis images in the supplied planes and phases. Organ and vascular assessment is limited by the supplied acquisition.",
    findingSections: ["Liver and biliary system", "Pancreas, spleen and adrenal regions", "Kidneys, ureters and bladder where shown", "Bowel, mesentery and peritoneum", "Vessels and lymph node regions", "Bones and soft tissues"],
  },
  {
    id: "mri-brain",
    name: "MRI brain",
    modality: "MRI",
    bodyPart: "Brain",
    examinationType: "MRI brain",
    views: ["Multiplanar multisequence", "Diffusion-weighted", "Contrast-enhanced", "Non-contrast"],
    technique: "MRI brain using the supplied planes and sequences. Sequence-specific assessment is limited where a required sequence is absent or degraded.",
    findingSections: ["Brain parenchyma and signal", "Diffusion and susceptibility where assessable", "Ventricles and CSF spaces", "Visualised vessels, skull and scalp"],
  },
  {
    id: "mri-spine",
    name: "MRI spine",
    modality: "MRI",
    bodyPart: "Spine",
    examinationType: "MRI spine",
    views: ["Sagittal and axial", "Cervical spine", "Thoracic spine", "Lumbar spine", "Contrast-enhanced"],
    technique: "MRI of the stated spinal region using the supplied planes and sequences. Each level is assessed only where images are adequate.",
    findingSections: ["Alignment and vertebral bodies", "Cord or cauda equina where shown", "Discs and posterior elements", "Spinal canal and neural foramina", "Paravertebral soft tissues"],
  },
  {
    id: "mri-joint",
    name: "MRI joints",
    modality: "MRI",
    bodyPart: "Joint",
    examinationType: "MRI joint",
    views: ["Multiplanar multisequence", "Knee", "Shoulder", "Hip", "Ankle", "Wrist"],
    technique: "MRI of the stated joint using the supplied planes and sequences. Small structures are assessed only where resolution and coverage permit.",
    findingSections: ["Bones, marrow and cartilage", "Ligaments and tendons", "Menisci or labrum where applicable", "Joint fluid and soft tissues"],
  },
  {
    id: "other",
    name: "Other medical image",
    modality: "Other",
    bodyPart: "Other",
    examinationType: "Medical imaging study",
    views: ["As supplied"],
    technique: "Review of the supplied medical image or images. Examination-specific assessment is limited by modality, coverage and image quality.",
    findingSections: ["Image quality and coverage", "Visualised anatomical structures", "Observed abnormalities", "Limitations"],
  },
];

export function getRadiologyTemplate(id: string): RadiologyTemplate {
  return RADIOLOGY_TEMPLATES.find((template) => template.id === id) ?? RADIOLOGY_TEMPLATES[RADIOLOGY_TEMPLATES.length - 1];
}
