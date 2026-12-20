// Avisos no celular (Web Push), parte pura: o texto de cada aviso, o nome do aparelho, o que fazer com
// a resposta do serviço de push e em que situação o botão "Receber avisos no celular" está.

import { formatTimeBR, toDayKeyBR, weekdayOfDayKey } from "@/lib/dates";
import type { NotificationKind } from "./notifications";

/** O que vai para o service worker (public/sw.js). `url` é o que abre ao tocar no aviso. */
export type PushPayload = { title: string; body: string; url: string; tag?: string };

const WEEKDAYS = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];

/** "qui 18/12 às 15:00". */
export function pushSlotLabel(startsAt: Date): string {
  const key = toDayKeyBR(startsAt);
  const [, m, d] = key.split("-");
  return `${WEEKDAYS[weekdayOfDayKey(key)]} ${d}/${m} às ${formatTimeBR(startsAt)}`;
}

/** Primeiro nome do cliente (o aviso aparece na tela bloqueada). */
export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name.trim();
}

export type StaffPushInput = {
  kind: NotificationKind;
  customerName: string;
  serviceName: string;
  barberName: string;
  startsAt: Date;
  /** Remarcação: o horário de antes. */
  from?: { barberName: string; startsAt: Date };
};

/** Título "Novo agendamento" e texto "João, Corte com Luiz, qui 18/12 às 15:00" (lidos juntos na tela bloqueada). */
export function staffPushText(input: StaffPushInput): { title: string; body: string } {
  const who = firstName(input.customerName);
  const slot = `${input.serviceName} com ${input.barberName}, ${pushSlotLabel(input.startsAt)}`;
  if (input.kind === "RESCHEDULED" && input.from) {
    return { title: "Horário remarcado", body: `${who}, ${slot} (era ${pushSlotLabel(input.from.startsAt)}${input.from.barberName !== input.barberName ? ` com ${input.from.barberName}` : ""})` };
  }
  if (input.kind === "CANCELLED") return { title: "Horário cancelado", body: `${who}, ${slot}` };
  return { title: "Novo agendamento", body: `${who}, ${slot}` };
}

/** 404 e 410: a inscrição não existe mais (desinstalou, trocou de aparelho, revogou). Apagar. */
export const isGoneStatus = (status: number | undefined): boolean => status === 404 || status === 410;

/** Nome curto do aparelho a partir do User-Agent (só para mostrar). */
export function deviceLabel(userAgent: string | null | undefined): string {
  const ua = userAgent ?? "";
  if (/iPhone/i.test(ua)) return "iPhone";
  if (/iPad/i.test(ua) || (/Macintosh/i.test(ua) && /Mobile/i.test(ua))) return "iPad";
  if (/Android/i.test(ua)) return "Android";
  return "Computador";
}

// ─── Situação do botão no aparelho ─────────────────────────────────────────────

export type PushSupport = {
  /** O navegador tem service worker, PushManager e Notification. */
  supported: boolean;
  /** iPhone/iPad (Safari só tem push no app da Tela de Início). */
  ios: boolean;
  /** Aberto pelo ícone da Tela de Início (display-mode standalone). */
  standalone: boolean;
  permission: "default" | "granted" | "denied" | "unsupported";
  /** Este aparelho já tem inscrição. */
  subscribed: boolean;
  /** O servidor tem a chave VAPID (sem ela, ninguém recebe). */
  configured: boolean;
};

export type PushUiState = "not-configured" | "ios-install" | "unsupported" | "denied" | "on" | "off";

export function pushUiState(s: PushSupport): PushUiState {
  if (!s.configured) return "not-configured";
  if (s.ios && !s.standalone) return "ios-install";
  if (!s.supported) return "unsupported";
  if (s.permission === "denied") return "denied";
  if (s.subscribed && s.permission === "granted") return "on";
  return "off";
}
