// src/components/espian/stats.ts — as "ferramentas" de leitura do agente do EspIAn.
// Funções PURAS: recebem linhas de sessão e devolvem números. Quem calcula é o código, nunca o modelo de IA.
// Usadas em dois lugares: na demo pública (navegador, dados fictícios) e em api/agent.ts (servidor, dados reais).
// ATENÇÃO: api/agent.ts leva uma CÓPIA deste bloco (entre os marcadores "stats:inicio" e "stats:fim"),
// porque as Vercel Functions não importam de src/. Se mudar aqui, rode a sincronização descrita no README.

// stats:inicio
export type StatRow = {
  sid: string; started_at: string; device_id: string | null; visit_no: number | null; actions: number | null;
  active_s: number | null; city: string | null; region: string | null; referrer: string | null; device_kind: string | null;
  num?: number | null; // número do aparelho (#3), quando conhecido
  summary: { pages?: { p: string; views: number; time: number; scroll: number }[]; interest?: { k: string; hover: number; clicks: number }[] } | null;
};

const DAY = 86400000;
const STATS_TZ = "America/Fortaleza"; // Teresina/Picos (UTC-3, sem horário de verão)
const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: STATS_TZ, year: "numeric", month: "2-digit", day: "2-digit" });

export const midnightOf = (now: number) => Date.parse(dayFmt.format(new Date(now)) + "T00:00:00-03:00");
export const clampDias = (v: unknown, def = 7) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? Math.min(90, Math.max(1, n)) : def;
};
export function janela(dias: unknown, now: number) {
  const d = clampDias(dias);
  return { dias: d, inicio: midnightOf(now) - (d - 1) * DAY, fim: now };
}

const dentro = (r: StatRow, a: number, b: number) => { const t = Date.parse(r.started_at); return t >= a && t < b; };
// Textos vindos de visitantes (página, origem, cidade) são DADOS não confiáveis: limpa e corta antes de qualquer uso
export const limpa = (s: unknown) => String(s ?? "").replace(/[\u0000-\u001f<>`{}]/g, " ").replace(/\s+/g, " ").trim().slice(0, 80);
const somar = (m: Map<string, number>, k: string, n = 1) => m.set(k, (m.get(k) ?? 0) + n);
const topo = (m: Map<string, number>, n = 5) => [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n);
const arred = (n: number, c = 1) => Math.round(n * 10 ** c) / 10 ** c;

export function resumoPeriodo(rows: StatRow[], dias: unknown, now: number) {
  const j = janela(dias, now);
  const rs = rows.filter((r) => dentro(r, j.inicio, j.fim + 1));
  const aparelhos = new Set(rs.map((r) => r.device_id ?? r.sid));
  const novos = new Set(rs.filter((r) => (r.visit_no ?? 1) <= 1).map((r) => r.device_id ?? r.sid));
  const cidades = new Map<string, number>(), origens = new Map<string, number>(), paginas = new Map<string, number>(), porDia = new Map<string, number>();
  for (let i = 0; i < j.dias; i++) porDia.set(dayFmt.format(new Date(j.inicio + i * DAY + 12 * 3600000)), 0);
  for (const r of rs) {
    somar(cidades, limpa([r.city, r.region].filter(Boolean).join(" — ")) || "Local desconhecido");
    somar(origens, limpa(r.referrer) || "Direto");
    for (const p of new Set((r.summary?.pages ?? []).map((x) => limpa(x.p)))) somar(paginas, p);
    const k = dayFmt.format(new Date(r.started_at));
    if (porDia.has(k)) somar(porDia, k);
  }
  const lista = (m: Map<string, number>) => topo(m).map(([nome, visitas]) => ({ nome, visitas }));
  return {
    periodo: `últimos ${j.dias} ${j.dias === 1 ? "dia" : "dias"} (hoje incluído)`,
    visitas: rs.length,
    aparelhos_unicos: aparelhos.size,
    aparelhos_novos: novos.size,
    aparelhos_recorrentes: aparelhos.size - novos.size,
    visitas_com_interesse_alto: rs.filter((r) => (r.actions ?? 0) > 0 || (r.active_s ?? 0) >= 120).length,
    acoes_de_interesse: rs.reduce((s, r) => s + (r.actions ?? 0), 0),
    tempo_ativo_medio_s: rs.length ? Math.round(rs.reduce((s, r) => s + (r.active_s ?? 0), 0) / rs.length) : 0,
    cidades: lista(cidades), origens: lista(origens), paginas: lista(paginas),
    visitas_por_dia: [...porDia.entries()].map(([dia, visitas]) => ({ dia, visitas })),
  };
}

// Nome amigável de uma página do portfólio ("/" → "Home"). Usado no painel e no agente.
const NOMES_PROJETO: Record<string, string> = { "espian": "EspIAn", "frete-ai": "FreteAI", "interamed": "InteraMed", "delivery-insights": "Delivery Insights" };
export function nomePagina(path: string | null | undefined): string {
  const p = (path ?? "").split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  const fixos: Record<string, string> = { "/": "Home", "/projetos": "Projetos", "/work": "Projetos", "/sobre": "Sobre", "/about": "Sobre", "/contato": "Contato", "/contact": "Contato", "/admin": "Painel admin" };
  if (fixos[p]) return fixos[p];
  const m = /^\/(?:projetos|project)\/([a-z0-9-]+)$/i.exec(p);
  if (m) {
    const slug = m[1].toLowerCase();
    return `Projeto · ${NOMES_PROJETO[slug] ?? slug.replace(/-/g, " ").replace(/^./, (x) => x.toUpperCase())}`;
  }
  return p;
}

export function paginasVistas(rows: StatRow[], dias: unknown, now: number) {
  const j = janela(dias, now);
  const m = new Map<string, { visitas: number; tempo: number; rolagem: number }>();
  for (const r of rows.filter((x) => dentro(x, j.inicio, j.fim + 1))) {
    for (const p of r.summary?.pages ?? []) {
      const k = limpa(p.p) || "/";
      const a = m.get(k) ?? { visitas: 0, tempo: 0, rolagem: 0 };
      a.visitas += 1; a.tempo += p.time ?? 0; a.rolagem += p.scroll ?? 0;
      m.set(k, a);
    }
  }
  return [...m.entries()].sort((a, b) => b[1].visitas - a[1].visitas).slice(0, 10)
    .map(([pagina, a]) => ({ pagina, nome: nomePagina(pagina), visitas: a.visitas, tempo_total_s: Math.round(a.tempo), rolagem_media_pct: Math.round(a.rolagem / a.visitas) }));
}

export function interesses(rows: StatRow[], dias: unknown, now: number) {
  const j = janela(dias, now);
  const m = new Map<string, { cliques: number; hover: number }>();
  for (const r of rows.filter((x) => dentro(x, j.inicio, j.fim + 1))) {
    for (const i of r.summary?.interest ?? []) {
      const k = limpa(i.k) || "?";
      const a = m.get(k) ?? { cliques: 0, hover: 0 };
      a.cliques += i.clicks ?? 0; a.hover += i.hover ?? 0;
      m.set(k, a);
    }
  }
  return [...m.entries()].sort((a, b) => b[1].cliques - a[1].cliques || b[1].hover - a[1].hover).slice(0, 10)
    .map(([elemento, a]) => ({ elemento, cliques: a.cliques, tempo_com_mouse_em_cima_s: arred(a.hover) }));
}

export function visitasEmDestaque(rows: StatRow[], dias: unknown, limite: unknown, now: number) {
  const j = janela(dias, now);
  const n = Math.min(10, Math.max(1, Math.round(Number(limite)) || 5));
  return rows.filter((r) => dentro(r, j.inicio, j.fim + 1) && ((r.actions ?? 0) > 0 || (r.active_s ?? 0) >= 120))
    .sort((a, b) => (b.actions ?? 0) - (a.actions ?? 0) || (b.active_s ?? 0) - (a.active_s ?? 0)).slice(0, n)
    .map((r) => ({
      aparelho: r.num ? `#${r.num}` : "não identificado", visita_do_aparelho: r.visit_no ?? 1,
      quando: new Intl.DateTimeFormat("pt-BR", { timeZone: STATS_TZ, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(r.started_at)),
      cidade: limpa(r.city) || "desconhecida", tipo: r.device_kind === "mobile" ? "celular" : "computador",
      tempo_ativo_s: r.active_s ?? 0, acoes: r.actions ?? 0, sid: r.sid,
    }));
}

export function compararPeriodos(rows: StatRow[], dias: unknown, now: number) {
  const j = janela(dias, now);
  const med = (a: number, b: number) => {
    const rs = rows.filter((r) => dentro(r, a, b));
    return {
      visitas: rs.length, aparelhos_unicos: new Set(rs.map((r) => r.device_id ?? r.sid)).size,
      acoes_de_interesse: rs.reduce((s, r) => s + (r.actions ?? 0), 0),
      tempo_ativo_medio_s: rs.length ? Math.round(rs.reduce((s, r) => s + (r.active_s ?? 0), 0) / rs.length) : 0,
    };
  };
  const atual = med(j.inicio, j.fim + 1);
  const anterior = med(j.inicio - j.dias * DAY, j.inicio);
  return { dias: j.dias, atual, anterior, diferenca_visitas: atual.visitas - anterior.visitas };
}

export const FERRAMENTAS = ["resumo_periodo", "paginas_mais_vistas", "interesses", "visitas_em_destaque", "comparar_periodos"] as const;
export function executarFerramenta(nome: string, args: any, rows: StatRow[], now: number): unknown {
  switch (nome) {
    case "resumo_periodo": return resumoPeriodo(rows, args?.dias, now);
    case "paginas_mais_vistas": return paginasVistas(rows, args?.dias, now);
    case "interesses": return interesses(rows, args?.dias, now);
    case "visitas_em_destaque": return visitasEmDestaque(rows, args?.dias, args?.limite, now);
    case "comparar_periodos": return compararPeriodos(rows, args?.dias, now);
    default: return { erro: "ferramenta desconhecida" };
  }
}
// stats:fim
