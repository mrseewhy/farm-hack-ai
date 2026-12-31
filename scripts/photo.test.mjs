// What reaches photo storage. All photos and locations here are made up.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Writable } from "node:stream";
import { v2 as cloudinary } from "cloudinary";
import sharp from "sharp";
import { cleanPhoto, PHOTO_MAX_PIXELS, UnreadablePhotoError } from "@/lib/clean-photo";
import { deleteStoredImage, privatePhotoLink, storeCropImage } from "@/lib/media";

// GitHub runs these with E2E_MODE on, which would write to a local folder instead.
delete process.env.E2E_MODE;

const PRIVATE = ["SECRET-PHONE", "SECRET-OWNER", "SECRET-XMP", "SECRET-TRAILER", "2026:12:31", "GPS"];
const picture = (width, height) => sharp({ create: { width, height, channels: 3, background: "#2a7" } });
/** The left half red and the right half blue, so a turn or a flip shows. */
const halves = (width, height) => picture(width, height).composite([
  { input: { create: { width: width / 2, height, channels: 3, background: "#f00" } }, left: 0, top: 0 },
  { input: { create: { width: width / 2, height, channels: 3, background: "#00f" } }, left: width / 2, top: 0 },
]);
const tag = (image) => image.withExif({
  IFD0: { Make: "SECRET-PHONE", Artist: "SECRET-OWNER", DateTime: "2026:12:31 10:00:00" },
  IFD3: { GPSLatitudeRef: "N", GPSLatitude: "9/1 4/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "7/1 29/1 0/1" },
}).withXmp('<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="9,4N" exif:UserComment="SECRET-XMP"/></rdf:RDF></x:xmpmeta>');

async function assertClean(bytes) {
  const { format, exif, xmp, iptc, icc, orientation, comments } = await sharp(bytes).metadata();
  assert.deepEqual({ format, exif, xmp, iptc, icc, orientation, comments },
    { format: "jpeg", exif: undefined, xmp: undefined, iptc: undefined, icc: undefined, orientation: undefined, comments: undefined });
  for (const text of PRIVATE) assert.equal(bytes.includes(text), false, text);
}

test("storage receives no location, device, owner or time, whatever the size or type", async (t) => {
  const sent = [];
  t.mock.method(cloudinary.uploader, "upload_stream", (options, done) => new Writable({
    write(chunk, _encoding, next) { sent.push(chunk); next(); },
    final(next) {
      next();
      assert.equal(options.type, "authenticated");
      done(undefined, { public_id: "id", secure_url: "https://example.com/id.jpg" });
    },
  }));
  for (const [width, height] of [[160, 120], [4000, 3000]]) {
    for (const type of ["jpeg", "png", "webp"]) {
      const original = Buffer.concat([await tag(picture(width, height)).toFormat(type).toBuffer(), Buffer.from("SECRET-TRAILER")]);
      // The original really does carry the private details.
      const before = await sharp(original).metadata();
      assert.ok(before.exif.includes("SECRET-PHONE") && before.xmp.includes("SECRET-XMP") && original.includes("SECRET-TRAILER"));
      sent.length = 0;
      // Only the storage id comes back, never an address.
      assert.equal(await storeCropImage(original), "id");
      const stored = Buffer.concat(sent);
      await assertClean(stored);
      const after = await sharp(stored).metadata();
      assert.deepEqual([after.width, after.height], width > 1200 ? [1200, 900] : [width, height]);
    }
  }
});

test("photos stay the right way up once the orientation tag is gone", async () => {
  // Where the red half must end up for each way a phone can be held.
  for (const [orientation, red] of [[1, "left"], [2, "right"], [3, "right"], [4, "left"], [5, "top"], [6, "top"], [7, "bottom"], [8, "bottom"]]) {
    const cleaned = await cleanPhoto(await halves(400, 200).jpeg().withMetadata({ orientation }).toBuffer());
    await assertClean(cleaned);
    const { data, info } = await sharp(cleaned).raw().toBuffer({ resolveWithObject: true });
    assert.deepEqual([info.width, info.height], orientation > 4 ? [200, 400] : [400, 200], `orientation ${orientation}`);
    const [x, y] = { left: [0.1, 0.5], right: [0.9, 0.5], top: [0.5, 0.1], bottom: [0.5, 0.9] }[red];
    const at = (Math.floor(y * info.height) * info.width + Math.floor(x * info.width)) * info.channels;
    assert.ok(data[at] > 200 && data[at + 2] < 60, `orientation ${orientation}: ${data.subarray(at, at + 3)}`);
  }
});

test("damaged, disguised and oversized files never reach storage", async (t) => {
  const upload = t.mock.method(cloudinary.uploader, "upload_stream", () => assert.fail("reached storage"));
  const real = readFileSync("evaluation/images/tomato-leaf-late-blight-cc0.jpg");
  const png = await picture(300, 300).png().toBuffer();
  const badPng = Buffer.from(png);
  badPng.fill(0xff, 60, png.length - 20);
  const side = Math.ceil(Math.sqrt(PHOTO_MAX_PIXELS)) + 8;
  const bomb = await picture(side, side).png({ compressionLevel: 9 }).toBuffer();
  assert.ok(bomb.length < 1024 * 1024, "a small file can unpack to a huge picture");
  for (const [name, bytes] of Object.entries({
    empty: Buffer.alloc(0),
    "renamed file": readFileSync("evaluation/images/fake.png"),
    "header only": real.subarray(0, 200),
    "cut off": real.subarray(0, Math.floor(real.length / 2)),
    "damaged PNG": badPng,
    "too many pixels": bomb,
  })) await assert.rejects(storeCropImage(bytes), UnreadablePhotoError, name);
  assert.equal(upload.mock.callCount(), 0);
});

test("a real leaf photo keeps its detail, and harmless extra bytes are accepted", async () => {
  const real = readFileSync("evaluation/images/tomato-leaf-late-blight-cc0.jpg");
  const cleaned = await cleanPhoto(real);
  const { width, height } = await sharp(real).metadata();
  const after = await sharp(cleaned).metadata();
  assert.equal(Math.max(after.width, after.height), Math.min(1200, Math.max(width, height)));
  const shrink = (input) => sharp(input).resize(after.width, after.height).removeAlpha().raw().toBuffer();
  const [a, b] = await Promise.all([shrink(real), shrink(cleaned)]);
  const difference = a.reduce((sum, value, i) => sum + Math.abs(value - b[i]), 0) / a.length;
  assert.ok(difference < 4, `average difference ${difference.toFixed(2)} of 255`);

  // Some phones leave padding between JPEG sections.
  const padded = Buffer.concat([real.subarray(0, 2), Buffer.from([0xff, 0xff, 0xff]), real.subarray(2)]);
  await assertClean(await cleanPhoto(padded));
  // See-through areas turn white, not black.
  const clear = await sharp({ create: { width: 200, height: 200, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
  assert.ok((await sharp(await cleanPhoto(clear)).raw().toBuffer())[0] > 250);
});

test("photo links are signed, expire within a minute, and deletion covers both kinds of file", async (t) => {
  const before = { ...cloudinary.config() };
  t.after(() => cloudinary.config(before));
  cloudinary.config({ cloud_name: "test", api_key: "key", api_secret: "SECRET" });
  const link = new URL(privatePhotoLink("farmhackai/crops/a"));
  assert.equal(link.searchParams.get("type"), "authenticated");
  const life = Number(link.searchParams.get("expires_at")) - Date.now() / 1000;
  assert.ok(life > 50 && life <= 60, `${life} seconds`);
  assert.ok(link.searchParams.get("signature") && !link.href.includes("SECRET"));

  const calls = [];
  let results = {};
  t.mock.method(cloudinary.uploader, "destroy", async (id, options) => {
    calls.push([id, options.type, options.invalidate]);
    return { result: results[options.type] ?? "not found" };
  });
  results = { authenticated: "ok" };
  await deleteStoredImage("a");
  assert.deepEqual(calls, [["a", "authenticated", true], ["a", "upload", true]]);
  results = { upload: "error" };
  await assert.rejects(deleteStoredImage("a"), /not confirmed/);
});
