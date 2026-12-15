"use client";

// Faixa de dias que rola para o lado. No celular desliza com o dedo; em telas maiores (>= 640 px) tem
// setas dos dois lados. A barra de rolagem nativa nunca aparece, e o dia escolhido (aria-current) fica
// sempre à vista, inclusive quando foi escolhido no calendário.

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

const arrow =
  "hidden size-11 shrink-0 items-center justify-center rounded-full border border-campo text-tinta hover:bg-tinta/10 focus-visible:outline-3 focus-visible:outline-tinta disabled:pointer-events-none disabled:opacity-30 sm:inline-flex";

export function DayStrip({ label, selected, children }: { label: string; selected: string; children: ReactNode }) {
  const ref = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });

  useEffect(() => {
    const ul = ref.current;
    if (!ul) return;
    const update = () => {
      const start = ul.scrollLeft <= 1;
      const end = ul.scrollLeft + ul.clientWidth >= ul.scrollWidth - 1;
      setEdge((e) => (e.start === start && e.end === end ? e : { start, end }));
    };
    const active = ul.querySelector<HTMLElement>('[aria-current="date"]');
    if (active) {
      const [a, box] = [active.getBoundingClientRect(), ul.getBoundingClientRect()];
      if (a.left < box.left || a.right > box.right) ul.scrollLeft += a.left - box.left - (box.width - a.width) / 2;
    }
    update();
    ul.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(ul);
    return () => {
      ul.removeEventListener("scroll", update);
      resize.disconnect();
    };
  }, [selected]);

  const move = (direction: 1 | -1) => ref.current?.scrollBy({ left: direction * ref.current.clientWidth * 0.8, behavior: "smooth" });

  return (
    <div className="flex items-center gap-2">
      <button type="button" aria-label="Dias anteriores" disabled={edge.start} onClick={() => move(-1)} className={arrow}>
        <ChevronLeft aria-hidden className="size-5" />
      </button>
      <ul
        ref={ref}
        aria-label={label}
        className="-mx-4 flex min-w-0 flex-1 gap-2 overflow-x-auto px-4 py-1 [scrollbar-width:none] sm:mx-0 sm:px-1 [&::-webkit-scrollbar]:hidden"
      >
        {children}
      </ul>
      <button type="button" aria-label="Próximos dias" disabled={edge.end} onClick={() => move(1)} className={arrow}>
        <ChevronRight aria-hidden className="size-5" />
      </button>
    </div>
  );
}
