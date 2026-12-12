// Onde ficam os comprovantes de despesa (interface ReceiptStorage):
// - SupabaseReceiptStorage: bucket PRIVADO "receipts" do Supabase Storage, com a chave secreta
//   (SUPABASE_SECRET_KEY + NEXT_PUBLIC_SUPABASE_URL). Leitura só por link assinado de 60 s.
// - LocalDiskReceiptStorage: só em desenvolvimento (fora de produção e fora da Vercel), em
//   var/receipts/ na raiz do projeto (não versionado). A rota do comprovante serve o arquivo.
// - Nenhum dos dois: comprovante desligado (o campo some da tela, com explicação).
// O caminho guardado em Expense.receiptPath é sempre "aaaa/mm/<uuid>.<ext>" (file-type.ts).

import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isReceiptPath } from "./file-type";

export const RECEIPTS_BUCKET = "receipts";
/** Validade do link de leitura do Supabase (segundos). */
export const SIGNED_URL_SECONDS = 60;

export type ReceiptOpen = { redirect: string } | { bytes: Uint8Array } | null;

export interface ReceiptStorage {
  readonly kind: "supabase" | "local";
  save(receiptPath: string, bytes: Uint8Array, contentType: string): Promise<void>;
  /** Supabase: link assinado e curto; local: os bytes. null se o arquivo não existe. */
  open(receiptPath: string): Promise<ReceiptOpen>;
  remove(receiptPath: string): Promise<void>;
}

function assertPath(receiptPath: string) {
  if (!isReceiptPath(receiptPath)) throw new Error("Caminho de comprovante inválido.");
}

export class SupabaseReceiptStorage implements ReceiptStorage {
  readonly kind = "supabase";
  private readonly client: SupabaseClient;

  constructor(url: string, secretKey: string) {
    this.client = createClient(url, secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
  }

  async save(receiptPath: string, bytes: Uint8Array, contentType: string) {
    assertPath(receiptPath);
    const { error } = await this.client.storage.from(RECEIPTS_BUCKET).upload(receiptPath, bytes, { contentType, upsert: false });
    if (error) throw new Error("Falha ao enviar o comprovante.");
  }

  async open(receiptPath: string): Promise<ReceiptOpen> {
    assertPath(receiptPath);
    const { data, error } = await this.client.storage.from(RECEIPTS_BUCKET).createSignedUrl(receiptPath, SIGNED_URL_SECONDS);
    if (error || !data?.signedUrl) return null;
    return { redirect: data.signedUrl };
  }

  async remove(receiptPath: string) {
    assertPath(receiptPath);
    await this.client.storage.from(RECEIPTS_BUCKET).remove([receiptPath]);
  }
}

export class LocalDiskReceiptStorage implements ReceiptStorage {
  readonly kind = "local";

  constructor(private readonly root: string) {}

  private file(receiptPath: string) {
    assertPath(receiptPath);
    return path.join(this.root, ...receiptPath.split("/"));
  }

  async save(receiptPath: string, bytes: Uint8Array) {
    const file = this.file(receiptPath);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes, { flag: "wx" });
  }

  async open(receiptPath: string): Promise<ReceiptOpen> {
    try {
      return { bytes: new Uint8Array(await readFile(this.file(receiptPath))) };
    } catch {
      return null;
    }
  }

  async remove(receiptPath: string) {
    await rm(this.file(receiptPath), { force: true });
  }
}

type Env = Record<string, string | undefined>;

export type ReceiptStorageKind = "supabase" | "local" | "off";

/** Qual armazenamento vale neste ambiente (sem criar cliente). */
export function receiptStorageKind(env: Env = process.env): ReceiptStorageKind {
  if (env.SUPABASE_SECRET_KEY && env.NEXT_PUBLIC_SUPABASE_URL) return "supabase";
  if (env.NODE_ENV !== "production" && !env.VERCEL && !env.VERCEL_ENV) return "local";
  return "off";
}

/** Pasta do armazenamento local (raiz do projeto). Ponha /var/ no .gitignore. */
export const LOCAL_RECEIPTS_DIR = path.join(process.cwd(), "var", "receipts");

/** O armazenamento deste ambiente, ou null quando o comprovante está desligado. */
export function getReceiptStorage(env: Env = process.env): ReceiptStorage | null {
  switch (receiptStorageKind(env)) {
    case "supabase":
      return new SupabaseReceiptStorage(env.NEXT_PUBLIC_SUPABASE_URL!, env.SUPABASE_SECRET_KEY!);
    case "local":
      return new LocalDiskReceiptStorage(LOCAL_RECEIPTS_DIR);
    case "off":
      return null;
  }
}
