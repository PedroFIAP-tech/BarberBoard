// Gravar o comprovante enviado no formulário: confere tamanho e tipo (pelos bytes) e grava no
// armazenamento do ambiente com um caminho novo. Erros com mensagem pronta para a tela.

import { randomUUID } from "node:crypto";
import { detectReceiptType, MAX_RECEIPT_BYTES, newReceiptPath } from "./file-type";
import type { ReceiptStorage } from "./storage";

export class ReceiptError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ReceiptError";
  }
}

/** Arquivo do formulário com conteúdo (o navegador manda um File vazio quando nada foi escolhido). */
export const hasFile = (value: FormDataEntryValue | null): value is File => typeof value === "object" && value !== null && value.size > 0;

/** Grava o arquivo e devolve o caminho para Expense.receiptPath. */
export async function storeReceipt(storage: ReceiptStorage, file: File, dayKey: string): Promise<string> {
  if (file.size > MAX_RECEIPT_BYTES) throw new ReceiptError("O comprovante passa de 4 MB. Envie uma foto ou um PDF menor.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = detectReceiptType(bytes);
  if (!type) throw new ReceiptError("O comprovante precisa ser uma foto (JPG, PNG, WebP ou HEIC) ou um PDF.");
  const receiptPath = newReceiptPath(dayKey, randomUUID(), type.ext);
  await storage.save(receiptPath, bytes, type.contentType);
  return receiptPath;
}

/** Apaga sem derrubar a ação (o arquivo órfão não atrapalha nada; a despesa já foi resolvida). */
export async function removeReceiptQuietly(storage: ReceiptStorage | null, receiptPath: string | null | undefined) {
  if (!storage || !receiptPath) return;
  try {
    await storage.remove(receiptPath);
  } catch {
    // ignorado de propósito
  }
}
