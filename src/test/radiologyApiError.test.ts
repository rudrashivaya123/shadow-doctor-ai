import { describe, expect, it } from "vitest";
import { radiologyInvocationError } from "@/features/radiology/api";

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
});
