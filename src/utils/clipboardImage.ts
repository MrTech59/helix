/**
 * Copies an image (data URL or HTTP(S) URL) to the OS clipboard as PNG via the
 * async Clipboard API. Converts non-PNG formats (JPEG, WebP, GIF, SVG) through
 * an offscreen canvas since Chromium / WebView2 `ClipboardItem` requires
 * `image/png`.
 */
export async function copyImageToClipboard(src: string): Promise<void> {
  if (
    typeof navigator === "undefined" ||
    !navigator.clipboard ||
    typeof navigator.clipboard.write !== "function" ||
    typeof ClipboardItem === "undefined"
  ) {
    throw new Error("Image clipboard API is unavailable in this environment");
  }

  let pngBlob: Blob;
  if (src.startsWith("data:image/png;base64,")) {
    const base64 = src.slice("data:image/png;base64,".length);
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    pngBlob = new Blob([bytes], { type: "image/png" });
  } else {
    const img = new Image();
    img.crossOrigin = "anonymous";
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error("Failed to load image for clipboard"));
      img.src = src;
    });
    const width = img.naturalWidth || img.width;
    const height = img.naturalHeight || img.height;
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) {
      throw new Error("Canvas 2D context unavailable");
    }
    ctx.drawImage(img, 0, 0);
    pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob);
        else reject(new Error("Failed to encode PNG blob"));
      }, "image/png");
    });
  }

  await navigator.clipboard.write([
    new ClipboardItem({ "image/png": pngBlob }),
  ]);
}
