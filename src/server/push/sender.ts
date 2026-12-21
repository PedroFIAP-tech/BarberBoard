// Quem entrega o aviso ao serviço de push do aparelho (Apple, Google, Mozilla). Em produção, a lib
// web-push com as chaves VAPID (grátis, sem serviço pago). Sem as 3 variáveis, ninguém recebe aviso
// (o botão mostra "ainda não configurado"). Os testes trocam o entregador por um falso.

import webpush from "web-push";
import type { PushPayload } from "@/domain/push";

export type PushTarget = { endpoint: string; p256dh: string; auth: string };

/** Resultado de uma entrega: ok, ou o status HTTP do serviço de push (404/410 = inscrição morta). */
export type DeliveryResult = { ok: true } | { ok: false; status?: number; error: string };

export interface PushSender {
  send(target: PushTarget, payload: PushPayload): Promise<DeliveryResult>;
}

export type VapidConfig = { publicKey: string; privateKey: string; subject: string };

export function vapidConfig(): VapidConfig | null {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim();
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim();
  const subject = process.env.VAPID_SUBJECT?.trim();
  if (!publicKey || !privateKey || !subject) return null;
  return { publicKey, privateKey, subject };
}

/** Chave pública para o navegador assinar (null = push desligado no servidor). */
export const vapidPublicKey = (): string | null => vapidConfig()?.publicKey ?? null;

class WebPushSender implements PushSender {
  constructor(private readonly vapid: VapidConfig) {}

  async send(target: PushTarget, payload: PushPayload): Promise<DeliveryResult> {
    try {
      await webpush.sendNotification(
        { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
        JSON.stringify(payload),
        // TTL: o serviço guarda até 1 h se o aparelho estiver desligado; "high" acorda o iPhone.
        { vapidDetails: this.vapid, TTL: 3600, urgency: "high", timeout: 10_000 },
      );
      return { ok: true };
    } catch (error) {
      const status = (error as { statusCode?: number } | null)?.statusCode;
      const name = error instanceof Error ? error.name : "erro";
      return { ok: false, status, error: status ? `HTTP ${status}` : name };
    }
  }
}

let override: PushSender | null = null;

/** Só para testes: troca o entregador (null volta ao normal). */
export function setPushSenderForTests(sender: PushSender | null): void {
  override = sender;
}

/** O entregador desta execução, ou null se o push não está configurado. */
export function getPushSender(): PushSender | null {
  if (override) return override;
  const vapid = vapidConfig();
  return vapid ? new WebPushSender(vapid) : null;
}
