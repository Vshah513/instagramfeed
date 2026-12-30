import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { clock, countOf, withoutDetails } from "@/lib/media";

it.each(["h264", "vp9"])("takes the filming place out of a clip without moving anything (%s)", async (name) => {
  const before = readFileSync(`tests/clips/${name}.mp4`);
  expect(before.includes("+42.3601-071.0589")).toBe(true);
  const out = await withoutDetails(new Blob([before]));
  const after = Buffer.from(await out.arrayBuffer());
  expect(after.includes("+42.3601-071.0589")).toBe(false);
  expect(after.length).toBe(before.length);
  expect(out.type).toBe("video/mp4");
  const frames = (b: Buffer) => b.subarray(b.indexOf("mdat"), b.indexOf("mdat") + b.readUInt32BE(b.indexOf("mdat") - 4) - 4);
  expect(frames(after).equals(frames(before))).toBe(true);
});
it("refuses files that aren't videos", async () => {
  for (const bad of ["", "not a video at all", "\0\0\0\x08ftyp"]) await expect(withoutDetails(new Blob([bad])), bad).rejects.toThrow();
});
it("names what's picked", () => {
  const photo = { seconds: null }, video = { seconds: 4 };
  expect([countOf([photo]), countOf([video, video]), countOf([photo, video])]).toEqual(["1 photo", "2 videos", "2 items"]);
  expect([clock(0.2), clock(9.6), clock(75)]).toEqual(["0:01", "0:10", "1:15"]);
});
