// src/components/espian/demoAgent.ts — "agente" da demo pública (sem IA, sem rede).
// Responde às perguntas sugeridas calculando sobre os dados FICTÍCIOS da demo, com as mesmas ferramentas
// (stats.ts) que o agente real usa. Serve para mostrar o fluxo; no painel real quem escreve a resposta é o Gemini.

import type { Source } from "./EspianPanel";
import type { AskAgent } from "./EspianAsk";
import { resumoPeriodo, paginasVistas, interesses, compararPeriodos, type StatRow } from "./stats";

export const DEMO_PERGUNTAS = ["Como foi a última semana?", "Quais páginas mais interessaram?", "De onde vêm os visitantes?"];

const pl = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const seg = (s: number) => (s < 60 ? `${s}s` : `${Math.floor(s / 60)}min ${s % 60}s`);

export function createDemoAgent(source: Source): AskAgent {
  return async (hist) => {
    await new Promise((r) => setTimeout(r, 450)); // só para parecer uma consulta de verdade
    const q = (hist[hist.length - 1]?.text ?? "").toLowerCase();
    const { sessions, devices } = await source.list(30);
    const num = new Map(devices.map((d) => [d.id, d.num]));
    const donos = new Set(devices.filter((d) => d.is_owner).map((d) => d.id));
    const rows: StatRow[] = sessions
      .filter((s) => !(s.device_id && donos.has(s.device_id)))
      .map((s) => ({ ...s, num: s.device_id ? num.get(s.device_id) ?? null : null }));
    const now = Date.now();

    if (/semana|per[ií]odo|resumo|como foi/.test(q)) {
      const r = resumoPeriodo(rows, 7, now), c = compararPeriodos(rows, 7, now);
      const dif = c.diferenca_visitas;
      return {
        answer:
          `Nos últimos 7 dias houve ${pl(r.visitas, "visita", "visitas")} de ${pl(r.aparelhos_unicos, "aparelho", "aparelhos")} (${r.aparelhos_novos} novos e ${r.aparelhos_recorrentes} recorrentes).\n` +
          `${pl(r.visitas_com_interesse_alto, "visita teve", "visitas tiveram")} interesse alto, com ${pl(r.acoes_de_interesse, "ação", "ações")} de interesse. Tempo ativo médio: ${seg(r.tempo_ativo_medio_s)}.\n` +
          `Em relação aos 7 dias anteriores: ${dif === 0 ? "mesmo número de visitas" : `${Math.abs(dif)} ${dif > 0 ? "a mais" : "a menos"}`}.`,
        tools: [{ name: "resumo_periodo", args: { dias: 7 } }, { name: "comparar_periodos", args: { dias: 7 } }],
      };
    }
    if (/p[aá]gina|interess|projeto|clique/.test(q)) {
      const p = paginasVistas(rows, 30, now).slice(0, 3), i = interesses(rows, 30, now).slice(0, 3);
      return {
        answer:
          `Páginas mais vistas em 30 dias: ${p.map((x) => `${x.pagina} (${x.visitas})`).join(", ") || "sem dados"}.\n` +
          `Elementos mais clicados: ${i.map((x) => `${x.elemento} (${x.cliques})`).join(", ") || "sem dados"}.`,
        tools: [{ name: "paginas_mais_vistas", args: { dias: 30 } }, { name: "interesses", args: { dias: 30 } }],
      };
    }
    if (/onde|cidade|origem|vêm|vem/.test(q)) {
      const r = resumoPeriodo(rows, 30, now);
      return {
        answer:
          `Cidades (30 dias): ${r.cidades.map((x) => `${x.nome} (${x.visitas})`).join(", ") || "sem dados"}.\n` +
          `Origens: ${r.origens.map((x) => `${x.nome} (${x.visitas})`).join(", ") || "sem dados"}.`,
        tools: [{ name: "resumo_periodo", args: { dias: 30 } }],
      };
    }
    return {
      answer: "Nesta demonstração eu só respondo às perguntas sugeridas. No painel real, o Gemini entende perguntas livres e escolhe as ferramentas sozinho.",
      tools: [],
    };
  };
}
