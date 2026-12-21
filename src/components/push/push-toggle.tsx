"use client";

// "Receber avisos no celular": liga e desliga os avisos (Web Push) NESTE aparelho. Só pede permissão
// quando a pessoa toca no botão. No iPhone, o push só existe no app da Tela de Início: fora dele, a tela
// explica como adicionar. O service worker (public/sw.js) é registrado aqui, na hora de ligar.

import { BellOff, BellRing } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { pushStatusAction, subscribePushAction, unsubscribePushAction } from "@/app/push/actions";
import { pillClass } from "@/components/ui-barber/buttons";
import { Notice } from "@/components/ui-barber/notice";
import { pushUiState, type PushUiState } from "@/domain/push";
import { cn } from "@/lib/utils";

export type PushStatus = { on: boolean; endpoint: string | null };

type Audience = "equipe" | "cliente";

const INTRO: Record<Audience, string> = {
  equipe: "Chega no celular quando um cliente agenda, remarca ou cancela pelo app. Tocar no aviso abre o dia na Agenda.",
  cliente: "A barbearia avisa no seu celular quando liberar um horário na lista de espera.",
};

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  const padded = (value + "=".repeat((4 - (value.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(padded);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  return bytes;
}

function deviceInfo() {
  const nav = navigator as Navigator & { standalone?: boolean };
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (nav.userAgent.includes("Macintosh") && nav.maxTouchPoints > 1);
  const standalone = window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
  const supported = "serviceWorker" in nav && "PushManager" in window && "Notification" in window;
  const permission = "Notification" in window ? Notification.permission : "unsupported";
  return { ios, standalone, supported, permission } as const;
}

async function currentSubscription(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration("/");
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export function PushToggle({
  audience,
  onStatus,
  title = "Avisos no celular",
  hideIfUnavailable = false,
  className,
}: {
  audience: Audience;
  onStatus?: (status: PushStatus) => void;
  title?: string;
  /** Convite: some se o servidor não tem push configurado. */
  hideIfUnavailable?: boolean;
  className?: string;
}) {
  const [state, setState] = useState<PushUiState | "loading">("loading");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [publicKey, setPublicKey] = useState<string | null>(null);

  const report = useCallback((on: boolean, endpoint: string | null) => onStatus?.({ on, endpoint }), [onStatus]);

  const refresh = useCallback(async () => {
    const info = deviceInfo();
    const sub = info.supported ? await currentSubscription().catch(() => null) : null;
    const status = await pushStatusAction(sub?.endpoint ?? null).catch(() => ({ publicKey: null, registered: false }));
    setPublicKey(status.publicKey);
    const next = pushUiState({ ...info, subscribed: !!sub && status.registered, configured: !!status.publicKey });
    setState(next);
    report(next === "on", next === "on" ? (sub?.endpoint ?? null) : null);
  }, [report]);

  useEffect(() => {
    // Lê o estado do aparelho (permissão, inscrição) só no navegador, depois de montar.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void refresh();
  }, [refresh]);

  async function enable() {
    if (!publicKey) return;
    setBusy(true);
    setError(null);
    try {
      // Primeiro a permissão, direto no toque (o iPhone recusa se vier depois de outra espera).
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setState(permission === "denied" ? "denied" : "off");
        return;
      }
      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: base64UrlToBytes(publicKey) }));
      const result = await subscribePushAction(sub.toJSON());
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setState("on");
      report(true, sub.endpoint);
    } catch {
      setError("Não deu para ligar os avisos neste aparelho. Tente de novo.");
    } finally {
      setBusy(false);
    }
  }

  async function disable() {
    setBusy(true);
    setError(null);
    try {
      const sub = await currentSubscription();
      if (sub) {
        const result = await unsubscribePushAction(sub.endpoint);
        if (!result.ok) {
          setError(result.error);
          return;
        }
        await sub.unsubscribe().catch(() => false);
      }
      setState("off");
      report(false, null);
    } finally {
      setBusy(false);
    }
  }

  if (state === "loading") return <div className={cn("min-h-11", className)} aria-busy="true" />;
  if (hideIfUnavailable && state === "not-configured") return null;

  return (
    <div data-avisos={state} className={cn("space-y-3", className)}>
      <div className="flex items-start gap-3">
        {state === "on" ? <BellRing aria-hidden className="mt-0.5 size-5 shrink-0" /> : <BellOff aria-hidden className="mt-0.5 size-5 shrink-0 text-tinta-2" />}
        <div className="min-w-0 space-y-1">
          <p className="font-semibold">{state === "on" ? "Avisos ligados neste aparelho" : title}</p>
          <p className="text-tinta-2">{message(state, audience)}</p>
        </div>
      </div>
      {state === "off" && (
        <button type="button" onClick={() => void enable()} disabled={busy} className={pillClass("primaria", "w-full sm:w-auto")}>
          {busy ? "Ligando…" : "Receber avisos no celular"}
        </button>
      )}
      {state === "denied" && (
        <button type="button" onClick={() => void refresh()} className={pillClass("contorno", "w-full sm:w-auto")}>
          Já liberei, conferir de novo
        </button>
      )}
      {state === "on" && (
        <button type="button" onClick={() => void disable()} disabled={busy} className={pillClass("contorno", "w-full sm:w-auto")}>
          {busy ? "Desligando…" : "Desligar neste aparelho"}
        </button>
      )}
      {error && <Notice tone="erro">{error}</Notice>}
    </div>
  );
}

function message(state: PushUiState, audience: Audience): string {
  switch (state) {
    case "not-configured":
      return audience === "equipe" ? "Ainda não configurado: faltam as chaves VAPID no servidor." : "Os avisos no celular ainda não estão disponíveis.";
    case "ios-install":
      return "No iPhone, os avisos só chegam no app da Tela de Início: no Safari, toque em Compartilhar (o quadrado com a seta), depois em “Adicionar à Tela de Início”. Abra o app pelo ícone e toque aqui de novo.";
    case "unsupported":
      return "Este navegador não recebe avisos. No Android, use o Chrome; no iPhone, o app da Tela de Início.";
    case "denied":
      return "Os avisos estão bloqueados neste aparelho. No iPhone: Ajustes → Notificações → Barbearia PH. No Android: toque no cadeado ao lado do endereço → Permissões → Notificações.";
    case "on":
      return audience === "equipe" ? "Você recebe aqui os avisos de agendamento. Para parar, desligue neste aparelho." : "Você recebe aqui os avisos da barbearia. Para parar, desligue neste aparelho.";
    case "off":
      return INTRO[audience];
  }
}

/** Convite do cliente depois de agendar: "Quer receber avisos no celular?" (só pede permissão no toque). */
export function PushInvite({ className }: { className?: string }) {
  return (
    <section aria-label="Avisos no celular" className={cn("rounded-xl border border-contorno bg-cartao p-4", className)}>
      <PushToggle audience="cliente" title="Quer receber avisos no celular?" hideIfUnavailable />
    </section>
  );
}
