// Abre o comprovante de uma despesa. Só o dono. Supabase: redireciona para um link assinado de 60 s
// (o bucket é privado); armazenamento local (dev): serve o arquivo.

import { notFound } from "next/navigation";
import { getDb } from "@/lib/db";
import { isId } from "@/server/action-helpers";
import { requireOwner } from "@/server/auth/session";
import { contentTypeOfPath, isReceiptPath } from "@/server/receipts/file-type";
import { getReceiptStorage } from "@/server/receipts/storage";

export async function GET(_request: Request, { params }: RouteContext<"/b/despesas/[id]/comprovante">) {
  await requireOwner();
  const { id } = await params;
  if (!isId(id)) notFound();
  const expense = await getDb().expense.findUnique({ where: { id }, select: { receiptPath: true } });
  const storage = getReceiptStorage();
  if (!expense?.receiptPath || !isReceiptPath(expense.receiptPath) || !storage) notFound();
  const opened = await storage.open(expense.receiptPath);
  if (!opened) notFound();
  if ("redirect" in opened) {
    return new Response(null, { status: 302, headers: { Location: opened.redirect, "Cache-Control": "no-store" } });
  }
  return new Response(new Blob([opened.bytes as Uint8Array<ArrayBuffer>]), {
    headers: {
      "Content-Type": contentTypeOfPath(expense.receiptPath),
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox",
    },
  });
}
