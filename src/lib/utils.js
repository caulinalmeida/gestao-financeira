import { clsx } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * O tailwind-merge precisa conhecer a escala tipográfica do projeto.
 *
 * Sem isso ele lê `text-micro` como uma COR (não é tamanho que ele conheça) e,
 * ao ver `text-gf-text-muted` no mesmo `cn()`, apaga o primeiro: "a última
 * cor vence". O tamanho sumia em silêncio e o texto herdava o do pai. Foi achado
 * na barra lateral (a pergunta de cada seção saía em 14px em vez de 10px), mas
 * valia para todo `cn()` que junta tamanho e cor. A lista tem que acompanhar os
 * degraus de `--text-*` em src/index.css.
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [{ text: ["micro", "meta", "small", "body", "strong", "lead", "title", "hero"] }],
    },
  },
});

/**
 * Junta classes condicionais e resolve conflitos do Tailwind — a última vence.
 * Sem isso, `cn("p-2", "p-4")` deixaria as duas no DOM e o resultado dependeria
 * da ordem no CSS gerado, não da ordem da chamada.
 * Todo componente do shadcn/ui importa daqui.
 */
export function cn(...inputs) {
  return twMerge(clsx(inputs));
}
