"use client";

// Notificações da equipe: guarda a lista e o contador, lê as novas a cada ~30 s (o mesmo relógio da
// Agenda, sem recarregar a tela), abre a lista e mostra o aviso no canto quando chega uma. Os sininhos
// (topo no celular, menu lateral no desktop) ficam dentro deste componente e abrem a mesma lista.

import { Bell, X } from "lucide-react";
import Link from "next/link";
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { markAllReadAction, markReadAction } from "@/app/b/notificacoes/actions";
import { agendaHref } from "@/components/agenda/agenda-url";
import { useTick } from "@/components/agenda/use-auto-refresh";
import { pillClass } from "@/components/ui-barber/buttons";
import { PushToggle } from "@/components/push/push-toggle";
import { Sheet } from "@/components/ui-barber/sheet";
import { initialNotifications, markReadLocally, receiveFeed, type NotificationFeed, type NotificationItem } from "@/domain/notifications";
import { cn } from "@/lib/utils";

const ALERT_MS = 8_000;

const BellContext = createContext<{ unread: number; open: () => void } | null>(null);

const itemHref = (item: NotificationItem) => agendaHref({ dia: item.dayKey, barbeiro: item.barberId, visao: "dia" });

export function NotificationCenter({ feed: serverFeed, children }: { feed: NotificationFeed; children: ReactNode }) {
  const [state, setState] = useState(() => initialNotifications(serverFeed));
  const [lastServerFeed, setLastServerFeed] = useState(serverFeed);
  const [open, setOpen] = useState(false);
  // A tela foi atualizada pelo servidor (Agenda a cada ~30 s, ou depois de uma ação): vale a lista dela.
  if (serverFeed !== lastServerFeed) {
    setLastServerFeed(serverFeed);
    setState(receiveFeed(state, serverFeed));
  }

  /** Sobe a cada "marcar como lida": resposta de uma leitura que começou antes é descartada. */
  const version = useRef(0);
  const load = useCallback(async () => {
    const started = version.current;
    try {
      const res = await fetch("/b/notificacoes", { cache: "no-store" });
      if (!res.ok) return;
      const feed = (await res.json()) as NotificationFeed;
      if (started === version.current) setState((s) => receiveFeed(s, feed));
    } catch {
      // Sem rede: tenta de novo na próxima volta.
    }
  }, []);
  useTick(load);

  const { feed, alert } = state;
  const closeAlert = useCallback(() => setState((s) => ({ ...s, alert: null })), []);
  useEffect(() => {
    if (!alert) return;
    const timer = setTimeout(closeAlert, ALERT_MS);
    return () => clearTimeout(timer);
  }, [alert, closeAlert]);

  function openItem(item: NotificationItem) {
    setOpen(false);
    version.current++;
    setState((s) => markReadLocally(s, item.id));
    if (!item.read) void markReadAction(item.id);
  }

  async function readAll() {
    const newest = feed.items[0];
    if (!newest) return;
    version.current++;
    setState((s) => markReadLocally(s, null));
    await markAllReadAction(newest.createdAt).catch(() => false);
    version.current++;
    void load(); // confere com o banco (chegou outra nesse meio-tempo, ou não gravou)
  }

  return (
    <BellContext value={{ unread: feed.unread, open: () => { closeAlert(); setOpen(true); } }}>
      {children}

      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title="Notificações"
        className="lg:mt-4 lg:mb-auto lg:ml-[calc(var(--side-nav-w)+1rem)]"
      >
        {feed.items.length === 0 ? (
          <p className="pb-2 text-tinta-2">Nada por aqui ainda. Quando um cliente agendar, remarcar ou cancelar pelo app, o aviso aparece aqui.</p>
        ) : (
          <>
            {feed.unread > 0 && (
              <button type="button" onClick={() => void readAll()} className={cn(pillClass("contorno"), "mb-2")}>
                Marcar todas como lidas
              </button>
            )}
            <ul className="-mx-4 border-t border-linha">
              {feed.items.map((item) => (
                <li key={item.id} className="border-b border-linha last:border-b-0">
                  <Link href={itemHref(item)} onClick={() => openItem(item)} className={cn("flex gap-3 px-4 py-3 hover:bg-linha/60", item.read && "text-tinta-2")}>
                    <span aria-hidden className={cn("mt-2 size-2.5 shrink-0 rounded-full", !item.read && "bg-tinta")} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-baseline justify-between gap-3">
                        <span className={cn(!item.read && "font-semibold")}>
                          {!item.read && <span className="sr-only">Não lida: </span>}
                          {item.title}
                        </span>
                        <span className="shrink-0 text-sm text-tinta-2 tabular-nums">{item.when}</span>
                      </span>
                      <span className="mt-0.5 block wrap-anywhere">{item.text}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </>
        )}
        <PushToggle audience="equipe" title="Receber avisos no celular" className="mt-4 border-t border-linha pt-4" />
      </Sheet>

      {/* Canto de cima (embaixo fica o aviso com Desfazer das telas); no celular, abaixo do sininho. */}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-3 top-[calc(env(safe-area-inset-top)+3.75rem)] z-30 flex justify-end lg:top-3">
        {alert && !open && (
          <div data-aviso-novo className="pointer-events-auto flex w-full max-w-sm items-start rounded-xl border border-contorno bg-cartao-alto text-tinta shadow-lg">
            <Link href={itemHref(alert.item)} onClick={() => openItem(alert.item)} className="flex min-w-0 flex-1 gap-3 rounded-l-xl py-3 pl-4 hover:bg-tinta/5">
              <Bell aria-hidden className="mt-0.5 size-5 shrink-0" />
              <span className="min-w-0">
                <span className="block font-semibold">{alert.item.title}</span>
                <span className="block wrap-anywhere">{alert.item.text}</span>
                {alert.count > 1 && <span className="mt-1 block text-sm text-tinta-2">E mais {alert.count - 1} no sininho</span>}
              </span>
            </Link>
            <button type="button" onClick={closeAlert} aria-label="Fechar aviso" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-tinta-topo hover:bg-tinta/10">
              <X aria-hidden className="size-5" />
            </button>
          </div>
        )}
      </div>
    </BellContext>
  );
}

const bellLabel = (unread: number) => (unread > 0 ? `Notificações, ${unread} ${unread === 1 ? "não lida" : "não lidas"}` : "Notificações");
const shortCount = (n: number) => (n > 99 ? "99+" : n);

/** Sininho no topo preto, no celular. O ScreenTop reserva o lugar dele com --bell-w. */
export function TopBell() {
  const bell = useContext(BellContext);
  const unread = bell?.unread ?? 0;
  return (
    <div className="pointer-events-none absolute inset-x-0 top-[calc(env(safe-area-inset-top)+0.5rem)] z-10 mx-auto flex max-w-2xl justify-end px-[calc(var(--gutter)-0.5rem)] lg:hidden">
      <button type="button" onClick={bell?.open} aria-label={bellLabel(unread)} className="pointer-events-auto relative inline-flex size-11 items-center justify-center rounded-full text-tinta hover:bg-tinta/10">
        <Bell aria-hidden strokeWidth={2} className="size-6" />
        {unread > 0 && (
          <span aria-hidden className="absolute top-0.5 right-0 min-w-5 rounded-full bg-acao px-1 text-center text-xs leading-5 font-semibold text-acao-tinta tabular-nums">
            {shortCount(unread)}
          </span>
        )}
      </button>
    </div>
  );
}

/** Sininho do menu lateral, no desktop. */
export function SideBell() {
  const bell = useContext(BellContext);
  const unread = bell?.unread ?? 0;
  return (
    <button
      type="button"
      onClick={bell?.open}
      aria-label={bellLabel(unread)}
      className="flex min-h-12 w-full items-center gap-3 rounded-md border-l-[3px] border-transparent px-3 text-left text-tinta-2 transition-colors hover:bg-linha/60 hover:text-tinta"
    >
      <Bell aria-hidden strokeWidth={2} className="size-6 shrink-0" />
      <span className="flex-1">Notificações</span>
      {unread > 0 && (
        <span aria-hidden className="inline-flex min-w-6 items-center justify-center rounded-full bg-acao px-2 text-sm leading-6 font-semibold text-acao-tinta tabular-nums">
          {shortCount(unread)}
        </span>
      )}
    </button>
  );
}
