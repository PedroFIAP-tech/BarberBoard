// Comprovante de despesa no navegador: a foto é reduzida antes do envio (lado maior até 1600 px,
// JPEG ~0,8), para ficar bem abaixo do limite do corpo da requisição na Vercel (4,5 MB). PDF não é
// mexido: acima do limite, erro claro. As contas de tamanho são puras (testadas); a compressão usa o
// canvas do navegador.

/** Limite do comprovante (o servidor confere de novo em server/receipts). */
export const RECEIPT_MAX_BYTES = 4 * 1024 * 1024;
export const RECEIPT_MAX_SIDE = 1600;
export const RECEIPT_JPEG_QUALITY = 0.8;

/** Tamanho que cabe em `maxSide` mantendo a proporção; nunca aumenta a imagem. */
export function fitWithin(width: number, height: number, maxSide = RECEIPT_MAX_SIDE): { width: number; height: number } {
  if (!(width > 0) || !(height > 0)) throw new Error("Imagem sem tamanho.");
  const scale = Math.min(1, maxSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export const isPdf = (file: { type: string; name: string }) => file.type === "application/pdf" || /\.pdf$/i.test(file.name);

/** Mensagem de erro do comprovante, ou null quando pode enviar como está (só para PDF e para foto que o navegador não abre). */
export function receiptSizeError(file: { type: string; name: string; size: number }): string | null {
  if (file.size <= RECEIPT_MAX_BYTES) return null;
  return isPdf(file)
    ? "Esse PDF passa de 4 MB, o limite do envio. Exporte o PDF em tamanho menor ou mande uma foto do comprovante."
    : "Essa foto passa de 4 MB e não deu para reduzir aqui. Tire a foto de novo ou mande um print da tela.";
}

/**
 * Reduz a foto no navegador: lado maior até 1600 px, JPEG 0,8. Devolve null quando o navegador não
 * consegue abrir a imagem (ex.: HEIC fora do Safari); aí quem chama decide pelo tamanho original.
 */
export async function compressReceiptImage(file: File): Promise<File | null> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }
  const { width, height } = fitWithin(bitmap.width, bitmap.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", RECEIPT_JPEG_QUALITY));
  if (!blob) return null;
  const name = `${file.name.replace(/\.[^.]+$/, "") || "comprovante"}.jpg`;
  return new File([blob], name, { type: "image/jpeg", lastModified: Date.now() });
}
