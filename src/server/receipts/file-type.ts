// Comprovante de despesa: tipo do arquivo pelos primeiros bytes (não confia no nome nem no tipo
// que o navegador mandou), limite de tamanho e formato do caminho guardado em Expense.receiptPath.

/** 4 MB: o navegador reduz as fotos antes (lib/receipt-image); cabe no limite de 4,5 MB da Vercel. */
export const MAX_RECEIPT_BYTES = 4 * 1024 * 1024;

export type ReceiptType = { contentType: string; ext: "jpg" | "png" | "webp" | "heic" | "pdf" };

const startsWith = (bytes: Uint8Array, sig: number[], offset = 0) => sig.every((b, i) => bytes[offset + i] === b);
const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.slice(from, to));

/** Imagem (JPEG, PNG, WebP, HEIC) ou PDF; qualquer outra coisa → null. */
export function detectReceiptType(bytes: Uint8Array): ReceiptType | null {
  if (bytes.length < 12) return null;
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return { contentType: "image/jpeg", ext: "jpg" };
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { contentType: "image/png", ext: "png" };
  if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 12) === "WEBP") return { contentType: "image/webp", ext: "webp" };
  if (ascii(bytes, 0, 5) === "%PDF-") return { contentType: "application/pdf", ext: "pdf" };
  if (ascii(bytes, 4, 8) === "ftyp" && ["heic", "heix", "mif1", "msf1", "heim", "heis"].includes(ascii(bytes, 8, 12))) {
    return { contentType: "image/heic", ext: "heic" };
  }
  return null;
}

const CONTENT_TYPES: Record<ReceiptType["ext"], string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  heic: "image/heic",
  pdf: "application/pdf",
};

/** Caminho gerado pelo app: "aaaa/mm/<uuid>.<ext>". Qualquer outro formato é recusado (sem "..", sem "/" no começo). */
const RECEIPT_PATH = /^\d{4}\/\d{2}\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|webp|heic|pdf)$/;

export const isReceiptPath = (path: unknown): path is string => typeof path === "string" && RECEIPT_PATH.test(path);

export function contentTypeOfPath(path: string): string {
  const ext = path.split(".").pop() as ReceiptType["ext"];
  return CONTENT_TYPES[ext] ?? "application/octet-stream";
}

/** Caminho novo para um comprovante: pasta do mês da despesa + nome aleatório. */
export function newReceiptPath(dayKey: string, uuid: string, ext: ReceiptType["ext"]): string {
  const path = `${dayKey.slice(0, 4)}/${dayKey.slice(5, 7)}/${uuid}.${ext}`;
  if (!isReceiptPath(path)) throw new Error("Caminho de comprovante inválido.");
  return path;
}
