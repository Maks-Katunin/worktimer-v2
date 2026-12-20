export const photoLimits = {
  sourceBytes: 8 * 1024 * 1024,
  sourceSide: 8192,
  sourcePixels: 24_000_000,
  side: 256,
  bytes: 48 * 1024,
};

export type Crop = { zoom: number; x: number; y: number };
export const defaultCrop: Crop = { zoom: 1, x: 0, y: 0 };

export async function decodePhoto(file: File) {
  if (file.size === 0 || file.size > photoLimits.sourceBytes) throw new Error('Photo size');
  const bytes = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  const tag = (from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));
  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng = bytes[0] === 0x89 && tag(1, 8) === 'PNG\r\n\x1a\n';
  const isWebp = tag(0, 4) === 'RIFF' && tag(8, 12) === 'WEBP';
  if (!isJpeg && !isPng && !isWebp) throw new Error('Photo format');
  const image = await createImageBitmap(file, { imageOrientation: 'from-image' });
  if (
    Math.max(image.width, image.height) > photoLimits.sourceSide ||
    image.width * image.height > photoLimits.sourcePixels
  ) {
    image.close();
    throw new Error('Photo dimensions');
  }
  return image;
}

export function drawPhoto(canvas: HTMLCanvasElement, image: ImageBitmap, crop: Crop) {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas unavailable');
  const sourceSide = Math.min(image.width, image.height) / crop.zoom;
  const x = ((image.width - sourceSide) * (crop.x + 1)) / 2;
  const y = ((image.height - sourceSide) * (crop.y + 1)) / 2;
  context.fillStyle = '#f6f5ef';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, x, y, sourceSide, sourceSide, 0, 0, canvas.width, canvas.height);
}

export async function savePhoto(image: ImageBitmap, crop: Crop) {
  const canvas = document.createElement('canvas');
  canvas.width = photoLimits.side;
  canvas.height = photoLimits.side;
  drawPhoto(canvas, image, crop);
  const encode = (mime: string, quality: number) =>
    new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
  let mime = 'image/webp';
  for (const quality of [0.86, 0.72, 0.58, 0.44, 0.3]) {
    let blob = await encode(mime, quality);
    if (blob?.type !== mime && mime === 'image/webp') {
      mime = 'image/jpeg';
      blob = await encode(mime, quality);
    }
    if (blob?.type === mime && blob.size <= photoLimits.bytes) {
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    }
  }
  throw new Error('Photo could not be compressed to the size limit');
}
