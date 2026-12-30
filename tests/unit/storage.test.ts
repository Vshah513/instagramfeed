import { afterEach, expect, it, vi } from "vitest";
import { BlobNotFoundError } from "@vercel/blob";
import { fileSize, readVideo } from "@/lib/storage";

const { head, get } = vi.hoisted(() => ({ head: vi.fn(), get: vi.fn() }));
vi.mock("@vercel/blob", async (real) => ({ ...(await real<object>()), head, get }));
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

it("gives browsers the part of a video they asked for, whether or not storage does", async () => {
  vi.stubEnv("BLOB_STORE_ID", "store_test");
  const stream = (...parts: number[][]) => new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(new Uint8Array(p))); c.close(); } });
  const ask = async (range: string | null) => {
    const r = (await readVideo("video-1", range))!;
    return [r.status, r.headers.get("content-range"), r.headers.get("content-length"), [...new Uint8Array(await r.arrayBuffer())].join("")];
  };
  get.mockResolvedValueOnce({ stream: stream([3, 4]), headers: new Headers({ "content-range": "bytes 3-4/10", "content-length": "2" }) });
  expect(await ask("bytes=3-4")).toEqual([206, "bytes 3-4/10", "2", "34"]);
  expect(get.mock.lastCall![1].headers).toEqual({ Range: "bytes=3-4" });
  get.mockImplementation(async () => ({ stream: stream([0, 1, 2, 3], [4, 5, 6], [7, 8, 9]), headers: new Headers({ "content-length": "10" }) }));
  expect(await ask("bytes=0-1")).toEqual([206, "bytes 0-1/10", "2", "01"]);
  expect(await ask("bytes=5-8")).toEqual([206, "bytes 5-8/10", "4", "5678"]);
  expect(await ask("bytes=0-")).toEqual([206, "bytes 0-9/10", "10", "0123456789"]);
  expect(await ask("bytes=99-")).toEqual([416, "bytes */10", null, ""]);
  expect(await ask(null)).toEqual([200, null, "10", "0123456789"]);
});
