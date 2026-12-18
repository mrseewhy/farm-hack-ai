import { looksLikeImage } from "@/lib/image";

// Leave room for the server action's multipart envelope on Vercel.
// The original picker limit remains 10 MiB. Small photos pass through unchanged.
const MAX_WIRE_BYTES = 4 * 1024 * 1024;

export async function prepareCropUpload(file: File): Promise<File> {
  if (!looksLikeImage(new Uint8Array(await file.slice(0, 12).arrayBuffer()))) {
    throw new Error("Unsupported photo");
  }
  if (file.size <= MAX_WIRE_BYTES) return file;

  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Photo preparation unavailable");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.9, 0.75]) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", quality)
      );
      if (blob && blob.size > 0 && blob.size <= MAX_WIRE_BYTES) {
        return new File([blob], "crop.jpg", { type: "image/jpeg" });
      }
    }
    throw new Error("Photo exceeds upload limit");
  } finally {
    URL.revokeObjectURL(url);
  }
}
