import { afterEach, expect, it, vi } from "vitest";
import { BlobNotFoundError } from "@vercel/blob";
import { fileSize } from "@/lib/storage";

const head = vi.hoisted(() => vi.fn());
vi.mock("@vercel/blob", async (real) => ({ ...(await real<object>()), head }));
afterEach(() => vi.unstubAllEnvs());

it("tells a missing file apart from storage being down", async () => {
  vi.stubEnv("BLOB_STORE_ID", "store_test");
  head.mockResolvedValueOnce({ size: 42 });
  expect(await fileSize("photos/photo-1/full.jpg")).toBe(42);
  head.mockRejectedValueOnce(new BlobNotFoundError());
  expect(await fileSize("photos/photo-1/full.jpg")).toBeNull();
  head.mockRejectedValueOnce(new Error("down"));
  await expect(fileSize("photos/photo-1/full.jpg")).rejects.toThrow("down");
});
