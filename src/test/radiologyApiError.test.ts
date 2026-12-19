import { describe, expect, it } from "vitest";
import { radiologyInvocationError, readRadiologyGeneration } from "@/features/radiology/api";

describe("radiology service errors", () => {
  it("shows the actionable message returned by the service instead of only a non-2xx error", async () => {
    const error = new Error("Edge Function returned a non-2xx status code") as Error & { context: { json: () => Promise<unknown> } };
    error.context = { json: async () => ({ error: "AI usage is unavailable until workspace credits are restored. Completed batches are saved." }) };
    await expect(radiologyInvocationError(error)).resolves.toEqual(new Error("AI usage is unavailable until workspace credits are restored. Completed batches are saved."));
  });

  it("keeps the original message when no response body is available", async () => {
    const error = new Error("Network unavailable") as Error & { context: { json: () => Promise<unknown> } };
    error.context = { json: async () => { throw new Error("Not JSON"); } };
    await expect(radiologyInvocationError(error)).resolves.toEqual(new Error("Network unavailable"));
  });

  it("consumes keepalive frames without replaying analysis and returns saved progress", async () => {
    const data = { analysis_complete: false, completed_images: 30, total_images: 112, finalising: false };
    const response = new Response(`{"type":"working"}\n${JSON.stringify({ type: "result", status: 200, data })}\n`, { headers: { "content-type": "application/x-ndjson" } });
    await expect(readRadiologyGeneration(response)).resolves.toEqual(data);
  });

  it("shows service failures delivered after streaming headers", async () => {
    const response = new Response(JSON.stringify({ type: "result", status: 402, data: { error: "Restore AI credits. Completed batches are saved." } }) + "\n", { headers: { "content-type": "application/x-ndjson" } });
    await expect(readRadiologyGeneration(response)).rejects.toThrow("Restore AI credits. Completed batches are saved.");
  });

  it("does not treat a disconnected stream as successful or retry inference", async () => {
    const response = new Response('{"type":"working"}\n', { headers: { "content-type": "application/x-ndjson" } });
    await expect(readRadiologyGeneration(response)).rejects.toThrow("Reopen the study to check saved progress before resuming");
  });
});
