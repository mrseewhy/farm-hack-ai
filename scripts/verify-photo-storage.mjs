// Check the real photo storage account with a made-up photo, then delete it.
// Farmers' photos are not opened. Uploads and deletes two files of its own.
import { config } from "dotenv";
config({ path: process.env.FARMHACK_ENV_FILE ?? ".env", quiet: true });
delete process.env.E2E_MODE;
const [{ v2: cloudinary }, { default: sharp }, media] = await Promise.all([import("cloudinary"), import("sharp"), import("@/lib/media")]);
const cloud = cloudinary.config().cloud_name;
if (!cloud) {
  console.error("Cloudinary is not configured.");
  process.exit(1);
}
let failures = 0;
const check = (name, ok, detail = "") => {
  if (!ok) failures += 1;
  console.log(`${ok ? "pass" : "FAIL"}  ${name}${detail ? ` (${detail})` : ""}`);
};
const status = async (url) => (await fetch(url, { cache: "no-store" })).status;
const at = (type, id, change = "") => `https://res.cloudinary.com/${cloud}/image/${type}/${change}${id}.jpg`;
const wait = (seconds) => new Promise((done) => setTimeout(done, seconds * 1000));
const refused = (code) => code >= 400 && code < 500;

const photo = await sharp({ create: { width: 600, height: 400, channels: 3, background: "#2a7" } }).jpeg()
  .withExif({ IFD0: { Make: "TEST-PHONE" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "9/1 4/1 0/1" } }).toBuffer();
const made = [];
try {
  const id = await media.storeCropImage(photo);
  made.push(id);
  for (const [name, url] of [
    ["original", at("authenticated", id)], ["original as a public file", at("upload", id)],
    ["thumbnail", at("authenticated", id, "w_100/")], ["thumbnail as a public file", at("upload", id, "w_100/")],
    ["guessed signature", at("authenticated", id, "s--AAAAAAAA--/")],
  ]) {
    const code = await status(url);
    check(`anyone: ${name} is refused`, refused(code), code);
  }
  const bytes = await media.readStoredPhoto({ publicId: id, publicUrl: null });
  check("server: photo opens without hidden details", !(await sharp(bytes).metadata()).exif && !bytes.includes("TEST-PHONE"));
  const link = media.privatePhotoLink(id, 5);
  const before = await status(link);
  await wait(8);
  const after = await status(link);
  check("signed link: opens, then expires", before === 200 && refused(after), `${before}, then ${after}`);

  // A copy stored the old, open way, with its cached original and thumbnail.
  const open = await cloudinary.uploader.upload(`data:image/jpeg;base64,${bytes.toString("base64")}`, { folder: "farmhackai/crops" });
  made.push(open.public_id);
  const old = [open.secure_url, at("upload", open.public_id, "w_100/")];
  const warm = await Promise.all(old.map(status));
  await media.deleteStoredImage(open.public_id);
  let gone = [];
  let seconds = 0;
  for (; seconds <= 60; seconds += 5) {
    gone = await Promise.all(old.map(status));
    if (gone.every(refused)) break;
    await wait(5);
  }
  check("old open photo: opened before, gone after deletion", warm.every((code) => code === 200) && gone.every(refused), `${warm}, then ${gone} after about ${seconds}s`);

  await media.deleteStoredImage(id);
  const deleted = await status(media.privatePhotoLink(id));
  check("deleted private photo: even a new signed link fails", refused(deleted), deleted);
} finally {
  for (const id of made) await media.deleteStoredImage(id).catch(() => console.error("Delete this test file by hand:", id));
}
console.log(failures ? `${failures} check(s) failed.` : "All checks passed. The test files were deleted.");
process.exitCode = failures ? 1 : 0;
