import { describe, expect, it } from "vitest";
import { radiologyModelRequest, type VisionContent } from "../../supabase/functions/radiology-reports/model-request";

describe("faster radiology model safeguards", () => {
  it("sends every image at high detail to the approved image-capable model without weakening the supplied safety instructions", () => {
    const content: VisionContent = Array.from({ length: 5 }, (_, index) => ({ type: "input_image", image_url: `data:image/png;base64,test${index}`, detail: "high" }));
    const request = radiologyModelRequest("Never invent findings. Requires specialist review.", content, { type: "object" });
    expect(request.model).toBe("openai/gpt-5.4-mini");
    expect(request.input[0].content).toEqual(content);
    expect(request.instructions).toBe("Never invent findings. Requires specialist review.");
    expect(request.reasoning.effort).toBe("low");
    expect(request.text.format.strict).toBe(true);
  });

  it("keeps final synthesis structured and uses its separately selected reasoning effort", () => {
    const schema = { type: "object", required: ["findings", "specialist_review_required"] };
    const request = radiologyModelRequest("Use all completed batch evidence.", [{ type: "input_text", text: "All 112 images analysed." }], schema, "medium");
    expect(request.reasoning.effort).toBe("medium");
    expect(request.text.format.schema).toEqual(schema);
    expect(request.input[0].content).toEqual([{ type: "input_text", text: "All 112 images analysed." }]);
  });
});