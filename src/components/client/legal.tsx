// Peças das páginas /privacidade e /termos: links (Entrar, Confirmar, Detalhes), seção de texto e o
// bloco "Fale com a barbearia" com o contato cadastrado (ShopSettings).

import Link from "next/link";
import type { ReactNode } from "react";
import { SectionTitle } from "@/components/ui-barber/screen-top";
import { formatWhatsAppBR, waMeLink } from "@/domain/phone";
import { cn } from "@/lib/utils";

/** Data da última mudança no texto das duas páginas (mudou o texto, muda a data). */
export const LEGAL_UPDATED_AT = "13 de dezembro de 2026";

/** "Termos de uso · Privacidade", com toque de 44 px. */
export function LegalLinks({ className, lead }: { className?: string; lead?: ReactNode }) {
  return (
    <div className={cn("text-center text-sm text-tinta-2", className)}>
      {lead && <p>{lead}</p>}
      <p className="flex items-center justify-center gap-1">
        <Link href="/termos" className="inline-flex min-h-11 items-center px-1 underline">
          Termos de uso
        </Link>
        <span aria-hidden>·</span>
        <Link href="/privacidade" className="inline-flex min-h-11 items-center px-1 underline">
          Privacidade
        </Link>
      </p>
    </div>
  );
}

export function LegalSection({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={id} className="space-y-2.5">
      <SectionTitle id={id}>{title}</SectionTitle>
      <div className="space-y-2.5 leading-relaxed">{children}</div>
    </section>
  );
}

/** Lista com marcadores dentro de uma LegalSection. */
export function Bullets({ children }: { children: ReactNode }) {
  return <ul className="list-disc space-y-1.5 pl-5">{children}</ul>;
}

export type LegalContact = { name: string; address: string | null; whatsapp: string | null; instagram: string | null };

/** Como falar com a barbearia (o que estiver cadastrado; sempre dá para pedir pessoalmente). */
export function LegalContactList({ shop }: { shop: LegalContact }) {
  return (
    <ul className="border-t border-linha">
      {shop.whatsapp && (
        <li className="flex items-center justify-between gap-3 border-b border-linha py-2">
          <span className="text-tinta-2">WhatsApp</span>
          <a href={waMeLink(shop.whatsapp)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold underline">
            {formatWhatsAppBR(shop.whatsapp)}
          </a>
        </li>
      )}
      {shop.instagram && (
        <li className="flex items-center justify-between gap-3 border-b border-linha py-2">
          <span className="text-tinta-2">Instagram</span>
          <a href={`https://instagram.com/${shop.instagram}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center font-semibold underline">
            @{shop.instagram}
          </a>
        </li>
      )}
      <li className="flex items-center justify-between gap-3 border-b border-linha py-3">
        <span className="text-tinta-2">Pessoalmente</span>
        <span className="text-right">{shop.address ?? shop.name}</span>
      </li>
    </ul>
  );
}
