// src/components/espian/EspianPanel.tsx — painel visual do EspIAn (reutilizado pelo /admin e pela demo pública)
// Não fala com o banco: recebe uma "fonte de dados" (Source). No /admin a fonte é o Supabase real;
// na demo do portfólio é uma fonte em memória com dados 100% fictícios.
// Sem dependências novas (React + SVG). Tema escuro próprio, isolado em `.ea`.

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { nomePagina } from "./stats";
import { EspianAsk, type AskAgent } from "./EspianAsk";

const TZ = "America/Fortaleza";

/* ───────────────────────── Tipos ───────────────────────── */

export type Device = {
  id: string; num: number; alias: string | null; notes: string | null; is_owner: boolean; visits: number;
  first_seen: string; last_seen: string; model: string | null; os: string | null; browser: string | null;
  device_kind: string | null; screen: string | null; gpu: string | null; tz: string | null; lang: string | null;
  last_city: string | null; last_region: string | null; last_country: string | null;
  vids: string[] | null; ip_hashes: string[] | null;
};
export type PageStat = { p: string; views: number; time: number; scroll: number };
export type Session = {
  sid: string; visitor_id: string; device_id: string | null; match_confidence: string | null; match_reason: string | null;
  visit_no: number | null; started_at: string; ended_at: string | null; duration_s: number | null; active_s: number | null;
  pages: number | null; clicks: number | null; max_scroll: number | null; actions: number | null;
  city: string | null; region: string | null; country: string | null; browser: string | null; os: string | null;
  device_kind: string | null; referrer: string | null; utm: string | null; is_returning: boolean | null;
  summary: { pages?: PageStat[]; interest?: { k: string; hover: number; clicks: number }[] } | null;
};
export type Ev = { type: string; path: string | null; label: string | null; value: number | null; meta: Record<string, any> | null; created_at: string };

/* ───────────────────────── Fonte de dados (injetável) ───────────────────────── */

export type DevicePatch = Partial<Pick<Device, "alias" | "notes" | "is_owner">>;
export type Source = {
  /** Visitas do período (days = 0 → tudo) e todos os aparelhos. */
  list: (days: number) => Promise<{ sessions: Session[]; devices: Device[] }>;
  /** Eventos brutos de uma visita (linha do tempo). */
  events: (sid: string) => Promise<Ev[]>;
  /** Histórico de visitas de um aparelho. */
  history: (deviceId: string) => Promise<Session[]>;
  /** Busca uma visita específica (link direto ?sid=). */
  session: (sid: string) => Promise<Session | null>;
  /** Salva nome/anotação/"meu aparelho". Devolve o aparelho atualizado. */
  saveDevice: (id: string, patch: DevicePatch) => Promise<Device | null>;
};

/* ───────────────────────── Formatação ───────────────────────── */

const dt = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("pt-BR", { timeZone: TZ, hourCycle: "h23", ...o });
const F = {
  dateTime: dt({ day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }),
  time: dt({ hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  full: dt({ day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }),
  short: dt({ day: "2-digit", month: "2-digit" }),
};
const dayKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const hourFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" });
const dayKey = (t: number | string | Date) => dayKeyFmt.format(new Date(t));
const hourOf = (t: string) => Number(hourFmt.format(new Date(t))) % 24;

const fmtDur = (sec: number | null | undefined) => {
  const s = Math.max(0, Math.round(sec ?? 0));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return s % 60 ? `${m}min ${s % 60}s` : `${m}min`;
  return `${Math.floor(m / 60)}h ${m % 60}min`;
};
const fmtN = (n: number) => (n >= 10000 ? `${Math.round(n / 100) / 10}K` : String(n));
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);
const rel = (iso: string) => {
  const s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
  if (s < 90) return "há instantes";
  if (s < 3600) return `há ${Math.round(s / 60)}min`;
  if (s < 86400) return `há ${Math.round(s / 3600)}h`;
  const d = Math.round(s / 86400);
  return d === 1 ? "ontem" : `há ${d} dias`;
};
const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const place = (x: { city: string | null; region: string | null; country: string | null }) =>
  [[x.city, x.region].filter(Boolean).join(" — "), x.country].filter(Boolean).join(" · ") || "—";
const devName = (d: Device | undefined | null) =>
  d ? `#${d.num}${d.alias ? ` · ${d.alias}` : ""}` : "—";
const kindChar = (k: string | null | undefined) => (k === "mobile" ? "Celular" : "PC"); // texto puro (usado em <option>)

/* Tela estreita (celular): troca tabelas por cartões e ajusta os gráficos */
function useNarrow(max = 640) {
  const q = `(max-width:${max}px)`;
  const get = () => (typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(q).matches);
  const [n, setN] = useState(get);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return;
    const m = window.matchMedia(q);
    const f = () => setN(m.matches);
    f();
    m.addEventListener ? m.addEventListener("change", f) : m.addListener(f);
    return () => { m.removeEventListener ? m.removeEventListener("change", f) : m.removeListener(f); };
  }, [q]);
  return n;
}

/* Ícones de traço (estilo SF Symbols), sem imagens externas */
const ICONS: Record<string, string> = {
  phone: "M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM11 18h2",
  desktop: "M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 21h8M12 17v4",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM21 21l-4.3-4.3",
  lock: "M6 11h12v9H6zM8 11V8a4 4 0 0 1 8 0v3",
  refresh: "M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7",
  alert: "M12 3l10 18H2L12 3zM12 10v5M12 18h.01",
  close: "M6 6l12 12M18 6L6 18",
  chevron: "M9 6l6 6-6 6",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  list: "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01",
  chat: "M21 12a8 8 0 0 1-11.7 7.1L4 20l1-4.6A8 8 0 1 1 21 12z",
  cursor: "M5 3l14 7-6 2.2L10.8 19 5 3z",
  database: "M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6",
  bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9zM10.3 21a1.9 1.9 0 0 0 3.4 0",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8L12 3zM19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z",
};
function Ico({ n, size = 16 }: { n: string; size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}>
      <path d={ICONS[n]} />
    </svg>
  );
}
function Logo() {
  return (
    <span className="ea-logo" aria-hidden="true">
      <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
        <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="2.6" fill="#fff" stroke="none" />
      </svg>
    </span>
  );
}
const kindIcon = (k: string | null | undefined) => <span className="ea-kind"><Ico n={k === "mobile" ? "phone" : "desktop"} size={15} /></span>;

type Eng = "alto" | "médio" | "baixo";
const engOf = (s: Session): Eng =>
  (s.actions ?? 0) > 0 || (s.active_s ?? 0) >= 120 ? "alto" : (s.active_s ?? 0) >= 30 || (s.pages ?? 0) >= 3 ? "médio" : "baixo";
const ENG_LABEL: Record<Eng, string> = { alto: "Alto", médio: "Médio", baixo: "Baixo" };
const ENG_TONE: Record<Eng, string> = { alto: "hot", médio: "blue", baixo: "dim" };
const CONF_LABEL: Record<string, string> = { alta: "Alta", média: "Média", nova: "Novo" };
const CONF_TONE: Record<string, string> = { alta: "good", média: "warn", nova: "blue" };
const Pill = ({ tone, children }: { tone: string; children: ReactNode }) => <span className={`ea-pill ${tone}`}><i />{children}</span>;
const EngPill = ({ s }: { s: Session }) => <Pill tone={ENG_TONE[engOf(s)]}>{ENG_LABEL[engOf(s)]}</Pill>;
const ConfPill = ({ s }: { s: Session }) => (s.match_confidence && CONF_LABEL[s.match_confidence] ? <Pill tone={CONF_TONE[s.match_confidence]}>{CONF_LABEL[s.match_confidence]}</Pill> : <span className="text-muted-foreground">—</span>);

/* ───────────────────────── Linha do tempo (a partir dos eventos) ───────────────────────── */

function describe(e: Ev): string | null {
  const m = e.meta || {};
  const lab = e.label ? `"${cut(e.label, 50)}"` : "";
  const ctx = m.ctx && m.ctx !== e.label ? ` (${cut(String(m.ctx), 40)})` : "";
  switch (e.type) {
    case "session_start": return "Sessão iniciada";
    case "page_view": return `Abriu a página ${nomePagina(e.path)}`;
    case "click": return `Clicou em ${lab}${ctx}`;
    case "hover": return `Passou o mouse em ${lab}${ctx} por ${fmtDur((e.value ?? 0) / 1000)}`;
    case "scroll_depth": return `Rolou até ${e.value}% de ${nomePagina(e.path)}`;
    case "modal_open": return `Abriu o painel ${lab}`;
    case "outbound_click": return `Abriu link externo ${lab}${ctx} → ${m.href ?? ""}`;
    case "outbound_open":
    case "window_open": return `Abriu nova janela${e.label ? " " + lab : ""}${ctx} → ${m.href ?? ""}`;
    case "contact_click": return `Acionou contato ${lab} [${m.kind ?? "contato"}]`;
    case "download": return `Baixou arquivo ${m.href ?? lab}`;
    case "form_focus": return `Iniciou o preenchimento do campo ${lab}`;
    case "form_submit": return `Tentou enviar o formulário ${lab}`;
    case "form_sent": return `Formulário ${lab} enviado com sucesso`;
    case "copy": return `Copiou texto (${e.label})`;
    case "tab_hidden": return "Deixou a aba (outra janela ou segundo plano)";
    case "tab_visible": return `Retornou à aba após ${fmtDur(e.value)}`;
    case "rage_click": return `Cliques repetidos em ${lab}`;
    case "error": return `Erro registrado: ${e.label ?? ""}`;
    case "session_resume": return "Sessão retomada";
    case "session_end": return "Sessão encerrada";
    default: return null;
  }
}
const IMPORTANT = new Set(["outbound_click", "outbound_open", "window_open", "contact_click", "download", "form_sent", "error", "rage_click"]);

// Recarregar a página (ou abrir um endereço digitando-o) gera "Deixou a aba" e "Sessão encerrada" logo antes
// de a mesma aba abrir a página nova na mesma sessão. Não é saída do visitante: essas linhas são ocultadas.
const RECARGA_MS = 5000;
function indicesDeRecarga(lista: { type: string; t: number }[]): Set<number> {
  const fora = new Set<number>();
  for (let i = 0; i < lista.length; i++) {
    if (lista[i].type !== "session_end") continue;
    let j = i + 1;
    while (j < lista.length && (lista[j].type === "page_leave" || lista[j].type === "tab_hidden")) j++;
    const prox = lista[j];
    if (!prox || prox.type !== "page_view" || prox.t - lista[i].t > RECARGA_MS) continue;
    fora.add(i);
    for (let k = 0; k < lista.length; k++) {
      if (lista[k].type === "tab_hidden" && Math.abs(lista[k].t - lista[i].t) <= 1500) fora.add(k);
    }
  }
  return fora;
}

function buildTimeline(evs: Ev[]) {
  const sorted = evs.map((e) => ({ e, t: Number(e.meta?.ts) || Date.parse(e.created_at) })).sort((a, b) => a.t - b.t);
  const out: { t: number; text: string; important: boolean }[] = [];
  let prev = "";
  let prevT = 0;
  let scrollIdx = -1;
  let scrollPath = "";
  const recargas = indicesDeRecarga(sorted.map(({ e, t }) => ({ type: e.type, t })));
  for (const [i, { e, t }] of sorted.entries()) {
    if (recargas.has(i)) continue;
    const d0 = describe(e);
    if (!d0) continue;
    const text = (e.meta?.tab ? `[${e.meta.tab}] ` : "") + d0;
    if (e.type === "scroll_depth") {
      if (scrollIdx === out.length - 1 && scrollPath === e.path) { out[scrollIdx] = { ...out[scrollIdx], text }; continue; }
      scrollIdx = out.length;
      scrollPath = e.path ?? "";
    }
    if (text === prev && t - prevT < 2000) continue;
    prev = text; prevT = t;
    out.push({ t, text, important: IMPORTANT.has(e.type) });
  }
  return out;
}

function pagesFromEvents(evs: Ev[]): PageStat[] {
  const m = new Map<string, PageStat>();
  const g = (p: string) => { let x = m.get(p); if (!x) { x = { p, views: 0, time: 0, scroll: 0 }; m.set(p, x); } return x; };
  for (const e of evs) {
    if (!e.path) continue;
    if (e.type === "page_view") g(e.path).views++;
    else if (e.type === "page_leave") { const x = g(e.path); x.time += Number(e.value) || 0; x.scroll = Math.max(x.scroll, Number(e.meta?.scroll) || 0); }
    else if (e.type === "scroll_depth") { const x = g(e.path); x.scroll = Math.max(x.scroll, Number(e.value) || 0); }
  }
  return Array.from(m.values());
}

/* ───────────────────────── Estilo (cores de dados: paleta de referência, slots 1 e 2) ───────────────────────── */

export const CSS = `
.ea{
  --ea-bg:#000; --ea-surface:#161618; --ea-input:#1c1c1e; --ea-fg:#f5f5f7; --ea-muted:#98989f;
  --ea-line:rgba(255,255,255,.1); --ea-accent:#0a84ff;
  --s1:#0a84ff; --s2:#ff6a1a; --good:#30d158;
  color-scheme:dark; color:var(--ea-fg); min-height:100svh;
  font-family:-apple-system,BlinkMacSystemFont,"SF Pro Display","SF Pro Text","Inter",ui-sans-serif,system-ui,"Segoe UI",sans-serif;
  -webkit-font-smoothing:antialiased;
  background:
    radial-gradient(1000px 520px at 50% -14%,rgba(10,132,255,.16),transparent 62%),
    var(--ea-bg);
}
/* Os utilitários do Tailwind do site são redefinidos aqui dentro: o painel não depende do tema do site */
.ea .bg-background{background:var(--ea-surface)}
.ea .bg-card{background:rgba(255,255,255,.05)}
.ea .bg-muted{background:rgba(255,255,255,.08)}
.ea .hover\\:bg-muted:hover{background:rgba(255,255,255,.12)}
.ea .hover\\:bg-muted\\/60:hover,.ea .focus-visible\\:bg-muted\\/60:focus-visible{background:rgba(255,255,255,.06)}
.ea .border-border{border-color:var(--ea-line)}
.ea .divide-border>:not([hidden])~:not([hidden]){border-color:var(--ea-line)}
.ea .text-foreground{color:var(--ea-fg)}
.ea .text-muted-foreground{color:var(--ea-muted)}
.ea .bg-primary{background:var(--ea-accent)}
.ea .text-primary-foreground{color:#fff}
.ea input:not([type=checkbox]),.ea select{color:var(--ea-fg);background:var(--ea-input);border-color:var(--ea-line);border-radius:12px;outline:none;transition:border-color .15s,box-shadow .15s}
.ea input::placeholder{color:#6e6e73}
.ea input:focus-visible,.ea select:focus-visible{border-color:var(--ea-accent);box-shadow:0 0 0 4px rgba(10,132,255,.28)}
.ea input[type=checkbox]{accent-color:var(--ea-accent)}
.ea button{background:transparent;color:inherit;font-family:inherit;cursor:pointer;transition:background .18s,border-color .18s,transform .12s}
.ea button:active{transform:scale(.97)}
.ea button:focus-visible{outline:2px solid var(--ea-accent);outline-offset:2px}
.ea code{background:rgba(255,255,255,.08);border-radius:4px;padding:0 4px}
.ea table{font-variant-numeric:tabular-nums}
.ea table th{font-weight:500}

/* Cartões (vidro escuro, cantos grandes como no iOS) */
.ea .ea-glass{
  background:linear-gradient(180deg,rgba(255,255,255,.07),rgba(255,255,255,.035));
  border:1px solid var(--ea-line); border-radius:22px;
  -webkit-backdrop-filter:blur(18px) saturate(140%); backdrop-filter:blur(18px) saturate(140%);
  box-shadow:0 1px 0 rgba(255,255,255,.06) inset,0 18px 40px -20px rgba(0,0,0,.8);
  animation:ea-rise .5s cubic-bezier(.2,.7,.2,1) both;
}
.ea .ea-focus{border-color:var(--ea-accent);box-shadow:0 0 0 1px var(--ea-accent),0 12px 32px -16px rgba(0,0,0,.6)}
.ea .ea-header{position:sticky;top:0;z-index:20;background:rgba(0,0,0,.62);-webkit-backdrop-filter:blur(20px) saturate(180%);backdrop-filter:blur(20px) saturate(180%);border-bottom:1px solid var(--ea-line)}
.ea .ea-header button{border-radius:999px;padding:6px 14px;font-size:13px;font-weight:500;background:rgba(255,255,255,.09);border-color:transparent}
.ea .ea-header button:hover{background:rgba(255,255,255,.16)}
.ea .ea-brand{font-size:21px;font-weight:800;letter-spacing:-.045em;line-height:1}
.ea .ea-brand i{font-style:normal;color:var(--s2)}
.ea .ea-live{display:inline-flex;align-items:center;gap:7px;padding:5px 12px;border-radius:999px;font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--ea-fg);background:rgba(255,255,255,.07)}
.ea .ea-dot{width:7px;height:7px;border-radius:50%;background:var(--good);animation:ea-pulse 2s ease-out infinite}
.ea .ea-num{letter-spacing:-.04em;line-height:1}
.ea .ea-cap{font-size:11px;font-weight:700;letter-spacing:.12em;text-transform:uppercase;color:var(--ea-muted)}
.ea .ea-tabs{display:flex;gap:2px;padding:3px;width:fit-content;max-width:100%;overflow-x:auto;border-radius:999px;background:rgba(255,255,255,.08)}
.ea .ea-tab{padding:7px 18px;border-radius:999px;font-size:14px;font-weight:500;color:var(--ea-muted);white-space:nowrap}
.ea .ea-tab:hover{color:var(--ea-fg)}
.ea .ea-tab.on{color:#000;font-weight:600;background:#f5f5f7;box-shadow:0 2px 10px rgba(0,0,0,.45)}
.ea .ea-tip{pointer-events:none;white-space:nowrap;border:1px solid var(--ea-line);border-radius:12px;padding:6px 10px;background:rgba(28,28,30,.94);-webkit-backdrop-filter:blur(12px);backdrop-filter:blur(12px);box-shadow:0 8px 24px rgba(0,0,0,.6)}

/* Destaque no topo (estilo vitrine: número enorme + o que importa) */
.ea .ea-hero{position:relative;overflow:hidden;display:grid;gap:26px;grid-template-columns:minmax(0,1fr);padding:clamp(22px,4vw,44px);border-radius:30px;border:1px solid var(--ea-line);
  background:radial-gradient(720px 320px at 88% -25%,rgba(10,132,255,.34),transparent 62%),radial-gradient(520px 280px at -4% 125%,rgba(255,106,26,.2),transparent 62%),linear-gradient(180deg,#151517,#0a0a0b);
  animation:ea-rise .5s cubic-bezier(.2,.7,.2,1) both}
@media (min-width:860px){.ea .ea-hero{grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);align-items:end}}
.ea .ea-hero-n{margin:14px 0 10px;font-size:clamp(68px,14vw,140px);font-weight:800;letter-spacing:-.065em;line-height:.88;background:linear-gradient(180deg,#fff 30%,#8e8e93);-webkit-background-clip:text;background-clip:text;color:transparent}
.ea .ea-hero-l{font-size:clamp(18px,2.4vw,24px);font-weight:600;letter-spacing:-.025em}
.ea .ea-hero-s{margin-top:8px;font-size:14px;line-height:1.5;color:var(--ea-muted)}
.ea .ea-hl-i{display:flex;justify-content:space-between;align-items:baseline;gap:14px;padding:13px 0;border-top:1px solid var(--ea-line)}
.ea .ea-hl-v{font-size:16px;font-weight:600;letter-spacing:-.015em;text-align:right;max-width:62%;overflow-wrap:anywhere}
.ea .ea-hl-v small{display:block;margin-top:2px;font-size:12px;font-weight:500;color:var(--ea-muted);letter-spacing:0}

/* Indicadores */
.ea .ea-tile{padding:18px 20px}
.ea .ea-tile .ea-num{margin-top:10px;font-size:clamp(30px,4vw,42px);font-weight:700}

/* Como o EspIAn trabalha (arquitetura) */
.ea .ea-sec-t{font-size:clamp(24px,3.4vw,34px);font-weight:800;letter-spacing:-.045em;line-height:1.05}
.ea .ea-sec-s{margin-top:6px;font-size:14px;line-height:1.55;color:var(--ea-muted);max-width:62ch}
.ea .ea-pipe{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(210px,1fr))}
.ea .ea-step{padding:20px;border-radius:22px;border:1px solid var(--ea-line);background:rgba(255,255,255,.04)}
.ea .ea-step h4{margin:10px 0 6px;font-size:18px;font-weight:700;letter-spacing:-.025em}
.ea .ea-step p{font-size:13px;line-height:1.55;color:var(--ea-muted)}
.ea .ea-chips{display:flex;flex-wrap:wrap;gap:8px}
.ea .ea-chip{padding:6px 13px;border-radius:999px;font-size:12.5px;font-weight:500;color:var(--ea-fg);background:rgba(255,255,255,.07);border:1px solid var(--ea-line)}
.ea .ea-arch{margin-top:34px}
.ea .ea-step{position:relative;overflow:hidden}
.ea .ea-ico{display:grid;place-items:center;width:46px;height:46px;border-radius:14px;color:#64b5ff;background:linear-gradient(160deg,rgba(10,132,255,.24),rgba(10,132,255,.08));box-shadow:0 0 0 1px rgba(10,132,255,.28) inset}
.ea .ea-step.ai .ea-ico{color:#ff9a62;background:linear-gradient(160deg,rgba(255,106,26,.26),rgba(255,106,26,.08));box-shadow:0 0 0 1px rgba(255,106,26,.32) inset}
.ea .ea-step h4{margin:16px 0 6px}
.ea .ea-foot{padding:26px 4px 8px;font-size:12px;line-height:1.6;color:var(--ea-muted);text-align:center}

/* Modo embutido (portfólio), portal da gaveta e avisos da demo */
.ea.ea-embedded{min-height:0;border-radius:28px;overflow:hidden;border:1px solid var(--ea-line);text-align:left}
.ea.ea-embedded .ea-header{position:static}
.ea.ea-portal{min-height:0;background:none;display:contents}
.ea .ea-badge{font-size:12px;line-height:1.35;padding:4px 11px;max-width:100%;border-radius:999px;color:#ffd9c9;background:rgba(255,106,26,.16);border:1px solid rgba(255,106,26,.45)}

/* Gráficos */
.ea .gl{stroke:rgba(255,255,255,.07);stroke-width:1}
.ea .ax{stroke:rgba(255,255,255,.2);stroke-width:1}
.ea .tk{fill:var(--ea-muted);font-size:10px}
.ea .bar{fill:url(#ea-grad);transition:filter .12s}
.ea .col{outline:none;cursor:default}
.ea .col:hover .bar,.ea .col:focus-visible .bar{filter:brightness(1.3)}
.ea .col:focus-visible .hit{stroke:#fff;stroke-opacity:.4}
.ea .hit{fill:transparent}
.ea .good{color:var(--good)}

/* ───── Acabamento premium (v2) ───── */
.ea .ea-logo{display:inline-grid;place-items:center;width:30px;height:30px;border-radius:9px;background:linear-gradient(145deg,#2d9bff,#0a60d6);box-shadow:0 0 0 1px rgba(255,255,255,.18) inset,0 6px 16px -6px rgba(10,132,255,.9)}
.ea .ea-brand{display:inline-flex;align-items:center;gap:10px}
.ea .ea-toolbar{display:flex;flex-wrap:wrap;align-items:center;gap:10px 14px;padding:12px 14px;border-radius:20px}
.ea .ea-seg{display:inline-flex;padding:3px;gap:2px;border-radius:999px;background:rgba(255,255,255,.08)}
.ea .ea-segb{padding:6px 14px;border-radius:999px;font-size:13px;font-weight:500;color:var(--ea-muted);white-space:nowrap}
.ea .ea-segb:hover{color:var(--ea-fg)}
.ea .ea-segb.on{background:#f5f5f7;color:#000;font-weight:600;box-shadow:0 2px 8px rgba(0,0,0,.4)}
.ea .ea-search{display:flex;align-items:center;gap:8px;flex:1 1 220px;min-width:180px;padding:0 14px;border-radius:999px;background:rgba(255,255,255,.07);border:1px solid transparent;color:var(--ea-muted)}
.ea .ea-search:focus-within{border-color:var(--ea-accent);box-shadow:0 0 0 4px rgba(10,132,255,.25)}
.ea .ea-search input{flex:1;min-width:0;width:auto!important;padding:9px 0;border:0!important;background:transparent!important;box-shadow:none!important;border-radius:0!important;font-size:14px}
.ea select{appearance:none;-webkit-appearance:none;padding:8px 34px 8px 14px!important;border-radius:999px!important;font-size:13px;font-weight:500;background-color:rgba(255,255,255,.08)!important;border-color:transparent!important;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%2398989f' stroke-width='3' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 13px center;max-width:240px}
.ea .ea-switch{display:inline-flex;align-items:center;gap:10px;font-size:13px;color:var(--ea-fg);cursor:pointer;user-select:none}
.ea .ea-switch input[type=checkbox]{appearance:none;-webkit-appearance:none;position:relative;flex:none;width:42px;height:26px;margin:0;border-radius:999px;background:#3a3a3e;border:0;cursor:pointer;transition:background .2s}
.ea .ea-switch input[type=checkbox]::after{content:"";position:absolute;top:2px;left:2px;width:22px;height:22px;border-radius:50%;background:#fff;box-shadow:0 2px 5px rgba(0,0,0,.4);transition:transform .22s cubic-bezier(.3,.7,.2,1)}
.ea .ea-switch input[type=checkbox]:checked{background:var(--good)}
.ea .ea-switch input[type=checkbox]:checked::after{transform:translateX(16px)}
.ea .ea-switch input[type=checkbox]:focus-visible{outline:2px solid var(--ea-accent);outline-offset:2px}
.ea .ea-pill{display:inline-flex;align-items:center;gap:7px;padding:3px 11px 3px 9px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap;background:rgba(255,255,255,.07);color:var(--ea-fg)}
.ea .ea-pill i{width:7px;height:7px;border-radius:50%;background:currentColor}
.ea .ea-pill.hot{color:#ff9a62;background:rgba(255,106,26,.14)}
.ea .ea-pill.blue{color:#64b5ff;background:rgba(10,132,255,.15)}
.ea .ea-pill.good{color:#5fe08a;background:rgba(48,209,88,.13)}
.ea .ea-pill.warn{color:#ffd166;background:rgba(255,204,0,.12)}
.ea .ea-pill.dim{color:var(--ea-muted);background:rgba(255,255,255,.06)}
.ea .ea-kind{display:inline-grid;place-items:center;width:28px;height:28px;border-radius:9px;background:rgba(255,255,255,.08);color:var(--ea-fg);vertical-align:middle;margin-right:10px}
.ea .ea-table{width:100%;min-width:780px;border-collapse:separate;border-spacing:0;font-size:14px}
.ea .ea-table th{padding:16px 14px;text-align:left;font-size:11px;font-weight:700;letter-spacing:.11em;text-transform:uppercase;color:var(--ea-muted);border-bottom:1px solid var(--ea-line);white-space:nowrap}
.ea .ea-table th:first-child,.ea .ea-table td:first-child{padding-left:22px}
.ea .ea-table th:last-child,.ea .ea-table td:last-child{padding-right:22px}
.ea .ea-table td{padding:15px 14px;border-bottom:1px solid rgba(255,255,255,.06);vertical-align:middle}
.ea .ea-table tbody tr{cursor:pointer;transition:background .15s}
.ea .ea-table tbody tr:hover{background:rgba(255,255,255,.05)}
.ea .ea-table tbody tr:last-child td{border-bottom:0}
.ea .ea-table tbody tr:focus-visible{outline:2px solid var(--ea-accent);outline-offset:-2px}
.ea .ea-table .r{text-align:right}
.ea .ea-when b{display:block;font-weight:600;letter-spacing:-.01em}
.ea .ea-when span{font-size:12px;color:var(--ea-muted)}
.ea .ea-dev{font-weight:600;letter-spacing:-.01em;white-space:nowrap}
.ea .ea-dev small{font-weight:500;font-size:12px;color:var(--ea-muted);margin-left:6px}
.ea .ea-row{display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px}

/* ───── Celular ───── */
.ea .ea-tabico{display:none}
.ea .ea-tabcount{margin-left:6px;padding:0 7px;border-radius:999px;font-size:11px;font-weight:700;background:rgba(255,255,255,.1);color:inherit;line-height:18px}
.ea .ea-tab.on .ea-tabcount{background:rgba(0,0,0,.12)}
.ea button,.ea label,.ea select{-webkit-tap-highlight-color:transparent;touch-action:manipulation}
.ea .ea-vlist{display:flex;flex-direction:column;gap:10px}
.ea .ea-vcard{display:flex;flex-direction:column;gap:12px;width:100%;padding:14px 16px;text-align:left;border-radius:20px;border:1px solid var(--ea-line);background:rgba(255,255,255,.05)}
.ea .ea-vcard:active{background:rgba(255,255,255,.1)}
.ea .ea-vtop{display:flex;align-items:center;gap:12px}
.ea .ea-vtop .ea-kind{margin-right:0;width:38px;height:38px;border-radius:12px}
.ea .ea-vmain{display:flex;flex-direction:column;min-width:0;flex:1}
.ea .ea-vmain b{font-size:15px;font-weight:600;letter-spacing:-.015em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ea .ea-vmain span{font-size:13px;color:var(--ea-muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ea .ea-vtime{display:flex;flex-direction:column;align-items:flex-end;flex:none}
.ea .ea-vtime b{font-size:15px;font-weight:600;letter-spacing:-.015em}
.ea .ea-vtime span{font-size:12px;color:var(--ea-muted)}
.ea .ea-vpills{display:flex;flex-wrap:wrap;align-items:center;gap:8px}
.ea .ea-vnum{font-size:12px;color:var(--ea-muted);margin-left:auto}
.ea .ea-more{align-self:center;padding:10px 22px;border-radius:999px;font-size:14px;font-weight:600;background:rgba(255,255,255,.09)}
@media (max-width:640px){
  .ea .ea-hide-sm{display:none!important}
  .ea input:not([type=checkbox]),.ea select{font-size:16px!important}
  .ea .ea-header>div{padding-left:16px;padding-right:16px;padding-top:calc(10px + env(safe-area-inset-top));padding-bottom:10px;gap:8px}
  .ea .ea-header .ml-auto{gap:6px}
  .ea .ea-header button{padding:7px 12px}
  .ea .ea-brand{font-size:19px}
  .ea .ea-badge{font-size:11px}
  .ea .ea-appmode main{padding-left:14px;padding-right:14px;padding-bottom:calc(112px + env(safe-area-inset-bottom))}
  .ea .ea-toolbar{padding:12px;gap:10px;border-radius:20px}
  .ea .ea-toolbar>.ea-seg{display:flex;width:100%;overflow-x:auto}
  .ea .ea-toolbar .ea-segb{flex:1;padding:9px 8px;font-size:13px}
  .ea .ea-search{flex:1 1 100%;min-height:44px}
  .ea .ea-toolbar select{width:100%;max-width:none;min-height:44px}
  .ea .ea-switch{width:100%;justify-content:space-between;flex-direction:row-reverse;min-height:36px}
  .ea .ea-hero{padding:22px 20px;border-radius:26px}
  .ea .ea-tile{padding:16px}
  .ea .ea-glass{border-radius:20px}
  .ea .ea-sec-t{font-size:26px}
  .ea .ea-step{padding:18px}
  .ea .ea-appmode .ea-tabs{position:fixed;left:12px;right:12px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:30;width:auto;max-width:none;justify-content:space-around;gap:2px;padding:6px;border-radius:28px;overflow:visible;background:rgba(28,28,30,.78);-webkit-backdrop-filter:blur(26px) saturate(180%);backdrop-filter:blur(26px) saturate(180%);border:1px solid rgba(255,255,255,.12);box-shadow:0 14px 44px rgba(0,0,0,.7)}
  .ea .ea-appmode .ea-tab{position:relative;flex:1;display:flex;flex-direction:column;align-items:center;gap:3px;padding:8px 2px 7px;border-radius:22px;font-size:10.5px;font-weight:600;color:#8e8e93;background:transparent;box-shadow:none}
  .ea .ea-appmode .ea-tab.on{color:var(--ea-accent);background:rgba(255,255,255,.1);box-shadow:none}
  .ea .ea-appmode .ea-tabico{display:block}
  .ea .ea-appmode .ea-tabcount{position:absolute;top:2px;left:calc(50% + 6px);margin:0;padding:0 5px;font-size:10px;line-height:15px;background:var(--s2);color:#fff}
  .ea .ea-appmode .ea-tab.on .ea-tabcount{background:var(--s2)}
  .ea aside{padding-bottom:calc(24px + env(safe-area-inset-bottom))}
}

@keyframes ea-rise{from{opacity:0;transform:translateY(10px)}to{opacity:1;transform:none}}
@keyframes ea-fade{from{opacity:0}to{opacity:1}}
@keyframes ea-pulse{0%{box-shadow:0 0 0 0 rgba(48,209,88,.55)}70%{box-shadow:0 0 0 8px rgba(48,209,88,0)}100%{box-shadow:0 0 0 0 rgba(48,209,88,0)}}
.ea aside{animation:ea-slide .3s cubic-bezier(.2,.7,.2,1) both}
@keyframes ea-slide{from{transform:translateX(24px);opacity:0}to{transform:none;opacity:1}}
@media (prefers-reduced-motion: reduce){.ea *{animation:none!important;transition:none!important}}
@media (forced-colors: active){.ea .bar{fill:Highlight}}
`;

/* ───────────────────────── Componentes de gráfico ───────────────────────── */

function niceStep(max: number) {
  const raw = Math.max(max, 1) / 4;
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  return [1, 2, 5, 10].map((k) => k * pow).find((v) => v >= raw) ?? raw;
}

type Col = { label: string; value: number; tip: string };

function Columns({ data, aria, wide = false }: { data: Col[]; aria: string; wide?: boolean }) {
  const narrow = useNarrow();
  const W = narrow ? 360 : wide ? 1000 : 640, H = narrow ? 190 : wide ? 230 : 200, L = 34, R = 8, T = 12, B = 24;
  const iw = W - L - R, ih = H - T - B;
  const step = niceStep(Math.max(0, ...data.map((d) => d.value)));
  const max = step * 4;
  const slot = iw / Math.max(1, data.length);
  const bw = Math.min(wide ? 30 : 24, slot * 0.7);
  const every = Math.max(1, Math.ceil(data.length / (narrow ? 5 : 8)));
  const [hot, setHot] = useState<number | null>(null);
  const ticks = [0, step * 2, step * 4];
  const yOf = (v: number) => T + ih - (v / max) * ih;

  return (
    <div className="relative" style={{ color: "inherit" }}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={aria} className="block w-full">
        <defs>
          <linearGradient id="ea-grad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--s1)" />
            <stop offset="100%" stopColor="var(--s1)" stopOpacity="0.45" />
          </linearGradient>
        </defs>
        {ticks.map((v) => (
          <g key={v}>
            <line className={v === 0 ? "ax" : "gl"} x1={L} x2={W - R} y1={yOf(v)} y2={yOf(v)} />
            <text className="tk" x={L - 6} y={yOf(v) + 3} textAnchor="end">{fmtN(v)}</text>
          </g>
        ))}
        {data.map((d, i) => {
          const h = (d.value / max) * ih;
          const x = L + i * slot + (slot - bw) / 2;
          const y = T + ih - h;
          const r = Math.min(4, h / 2, bw / 2);
          const path = `M${x},${y + h}L${x},${y + r}Q${x},${y} ${x + r},${y}L${x + bw - r},${y}Q${x + bw},${y} ${x + bw},${y + r}L${x + bw},${y + h}Z`;
          return (
            <g
              key={i}
              className="col"
              tabIndex={0}
              aria-label={d.tip}
              onPointerEnter={() => setHot(i)}
              onPointerMove={() => setHot(i)}
              onPointerLeave={() => setHot(null)}
              onFocus={() => setHot(i)}
              onBlur={() => setHot(null)}
            >
              <rect className="hit" x={L + i * slot} y={T} width={slot} height={ih} />
              {h > 0 && <path className="bar" d={path} />}
              {i % every === 0 && <text className="tk" x={L + i * slot + slot / 2} y={H - 8} textAnchor="middle">{d.label}</text>}
            </g>
          );
        })}
      </svg>
      {hot !== null && data[hot] && (
        <div
          className="ea-tip absolute z-10 text-xs"
          style={{
            left: `${((L + (hot + 0.5) * slot) / W) * 100}%`,
            top: `${(yOf(data[hot].value) / H) * 100}%`,
            transform: "translate(-50%, -120%)",
          }}
        >
          <div className="text-sm font-semibold text-foreground">{data[hot].value}</div>
          <div className="text-muted-foreground">{data[hot].tip}</div>
        </div>
      )}
    </div>
  );
}

function HBars({ rows, unit }: { rows: { label: string; value: number; sub?: string }[]; unit?: string }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="py-6 text-center text-sm text-muted-foreground">Sem dados no período.</p>;
  return (
    <ul className="space-y-3">
      {rows.map((r) => (
        <li key={r.label} className="flex items-center gap-3 text-sm" title={`${r.label}: ${r.value}${unit ? " " + unit : ""}${r.sub ? " · " + r.sub : ""}`}>
          <span className="w-28 shrink-0 truncate text-foreground sm:w-44" style={{ opacity: .86 }}>{r.label}</span>
          <span className="relative h-2 flex-1" style={{ background: "rgba(255,255,255,.07)", borderRadius: 999 }}>
            <span
              className="absolute left-0 top-0 h-full"
              style={{ width: `${Math.max(3, (r.value / max) * 100)}%`, background: "linear-gradient(90deg,#0a84ff,#4aa8ff)", borderRadius: 999 }}
            />
          </span>
          <span className="w-10 shrink-0 text-right font-medium text-foreground">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

function SegBar({ items }: { items: { label: string; value: number; color: string }[] }) {
  const total = items.reduce((n, i) => n + i.value, 0);
  if (!total) return <p className="py-6 text-center text-sm text-muted-foreground">Sem dados no período.</p>;
  const shown = items.filter((i) => i.value > 0);
  return (
    <div>
      <div className="flex gap-[3px]" style={{ borderRadius: 999, overflow: "hidden" }} role="img" aria-label={items.map((i) => `${i.label}: ${i.value}`).join(", ")}>
        {shown.map((i) => (
          <span key={i.label} title={`${i.label}: ${i.value} (${pct(i.value, total)}%)`} style={{ flex: i.value, height: 12, background: i.color }} />
        ))}
      </div>
      <div className="mt-5 grid grid-cols-2 gap-4">
        {items.map((i) => (
          <div key={i.label}>
            <div className="ea-cap flex items-center gap-2"><span style={{ width: 8, height: 8, borderRadius: 999, background: i.color, display: "inline-block" }} />{i.label}</div>
            <div className="ea-num mt-2 text-foreground" style={{ fontSize: 36, fontWeight: 700 }}>{pct(i.value, total)}%</div>
            <div className="mt-1 text-xs text-muted-foreground">{i.value} {i.value === 1 ? "visita" : "visitas"}</div>
          </div>
        ))}
      </div>
    </div>
  );
}

function ChartCard({ title, sub, table, children }: { title: string; sub?: string; table: string[][]; children: any }) {
  const [asTable, setAsTable] = useState(false);
  return (
    <section className="ea-glass p-5">
      <header className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold text-foreground" style={{ letterSpacing: "-.02em" }}>{title}</h3>
          {sub && <p className="text-xs text-muted-foreground">{sub}</p>}
        </div>
        <button type="button" onClick={() => setAsTable(!asTable)} className="rounded-full border border-border px-3 py-0.5 text-xs text-muted-foreground hover:bg-muted">
          {asTable ? "Ver gráfico" : "Ver tabela"}
        </button>
      </header>
      {asTable ? (
        <div className="max-h-56 overflow-auto">
          <table className="w-full text-sm">
            <tbody>
              {table.map((r, i) => (
                <tr key={i} className="border-t border-border first:border-0">
                  {r.map((c, k) => <td key={k} className={`py-1 ${k ? "text-right font-medium text-foreground" : "text-muted-foreground"}`}>{c}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : children}
    </section>
  );
}

function Tile({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="ea-glass ea-tile">
      <div className="ea-cap">{label}</div>
      <div className="ea-num text-foreground">{value}</div>
      {hint && <div className="mt-2 text-xs text-muted-foreground">{hint}</div>}
    </div>
  );
}

/* ───────────────────────── Destaque e arquitetura ───────────────────────── */

function Hero({ visits, label, devices, recurringPct, actions, highlights, live }: {
  visits: number; label: string; devices: number; recurringPct: number; actions: number;
  highlights: { k: string; v: string; sub?: string }[]; live: boolean;
}) {
  return (
    <section className="ea-hero" aria-label="Resumo do período">
      <div>
        <span className="ea-cap">{live ? "Resumo do período" : "Demonstração interativa"}</span>
        <div className="ea-hero-n ea-num">{fmtN(visits)}</div>
        <div className="ea-hero-l">{visits === 1 ? "visita" : "visitas"} · {label}</div>
        <p className="ea-hero-s">
          {fmtN(devices)} {devices === 1 ? "aparelho único" : "aparelhos únicos"} · {recurringPct}% voltaram · {fmtN(actions)} {actions === 1 ? "ação de interesse" : "ações de interesse"}
        </p>
      </div>
      {highlights.length > 0 && (
        <div>
          <div className="ea-cap" style={{ marginBottom: 4 }}>Destaques do período</div>
          {highlights.map((h) => (
            <div key={h.k} className="ea-hl-i">
              <span className="ea-cap">{h.k}</span>
              <span className="ea-hl-v">{h.v}{h.sub && <small>{h.sub}</small>}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

const PIPELINE: { i: string; t: string; d: string }[] = [
  { i: "cursor", t: "Coleta", d: "Um coletor próprio no portfólio registra páginas, rolagem, tempo ativo e cliques de interesse. Sem n8n, sem ferramenta pronta." },
  { i: "database", t: "Armazenamento", d: "Supabase (PostgreSQL) com RLS: só o administrador autenticado consegue ler os dados." },
  { i: "bell", t: "Alertas", d: "Telegram avisa sobre as visitas e envia um resumo diário às 8h, disparado por um cron na Vercel." },
  { i: "spark", t: "Agente de IA", d: "O Gemini escolhe ferramentas de leitura (function calling). O código calcula os números; a IA só explica." },
];
const STACK = ["React", "TypeScript", "Vercel Functions", "Supabase", "Telegram Bot API", "Gemini API", "Function calling", "Somente leitura"];

function Architecture() {
  return (
    <section className="ea-arch space-y-4" aria-label="Como o EspIAn funciona">
      <div>
        <h2 className="ea-sec-t">Como o EspIAn funciona.</h2>
        <p className="ea-sec-s">Do clique do visitante ao alerta no seu celular, sem ferramenta de automação pronta no meio. Cada etapa é código que eu entendo, versiono e consigo explicar.</p>
      </div>
      <div className="ea-pipe">
        {PIPELINE.map((p) => (
          <div key={p.t} className={`ea-step${p.i === "spark" ? " ai" : ""}`}><span className="ea-ico"><Ico n={p.i} size={22} /></span><h4>{p.t}</h4><p>{p.d}</p></div>
        ))}
      </div>
      <div className="ea-chips">{STACK.map((t) => <span key={t} className="ea-chip">{t}</span>)}</div>
    </section>
  );
}

/* ───────────────────────── Visão geral ───────────────────────── */

const PERIODS = [
  { id: "1", label: "Hoje", days: 1 },
  { id: "7", label: "7 dias", days: 7 },
  { id: "30", label: "30 dias", days: 30 },
  { id: "90", label: "90 dias", days: 90 },
  { id: "all", label: "Tudo", days: 0 },
];

function topN(map: Map<string, number>, n = 6) {
  return Array.from(map.entries()).sort((a, b) => b[1] - a[1]).slice(0, n).map(([label, value]) => ({ label, value }));
}
const bump = (m: Map<string, number>, k: string, by = 1) => m.set(k, (m.get(k) ?? 0) + by);

function Overview({ rows, devMap, days, demo }: { rows: Session[]; devMap: Map<string, Device>; days: number; demo: boolean }) {
  const s = useMemo(() => {
    const uniq = new Set<string>();
    const perDay = new Map<string, number>();
    const perHour = new Array(24).fill(0) as number[];
    const pagesM = new Map<string, number>();
    const cities = new Map<string, number>();
    const browsers = new Map<string, number>();
    const sources = new Map<string, number>();
    let mobile = 0, desktop = 0, actions = 0, activeSum = 0, activeN = 0;
    for (const r of rows) {
      uniq.add(r.device_id ?? r.visitor_id);
      bump(perDay, dayKey(r.started_at));
      perHour[hourOf(r.started_at)]++;
      if (r.device_kind === "mobile") mobile++; else desktop++;
      actions += r.actions ?? 0;
      if (r.active_s != null) { activeSum += r.active_s; activeN++; }
      bump(cities, r.city ? `${r.city}${r.region ? " — " + r.region : ""}` : "Desconhecido");
      bump(browsers, r.browser ?? "Outro");
      bump(sources, r.referrer || "Direto");
      for (const p of r.summary?.pages ?? []) bump(pagesM, p.p);
    }
    let recurring = 0;
    uniq.forEach((id) => { if ((devMap.get(id)?.visits ?? 0) > 1) recurring++; });

    // série diária contínua (dias sem visita aparecem com zero)
    const end = Date.parse(dayKey(Date.now()) + "T12:00:00-03:00");
    const first = rows.length ? Date.parse(dayKey(rows[rows.length - 1].started_at) + "T12:00:00-03:00") : end;
    const span = days > 0 ? days : Math.min(92, Math.round((end - first) / 86400000) + 1);
    const series: Col[] = [];
    for (let i = span - 1; i >= 0; i--) {
      const k = dayKey(end - i * 86400000);
      const v = perDay.get(k) ?? 0;
      series.push({ label: `${k.slice(8, 10)}/${k.slice(5, 7)}`, value: v, tip: `${k.slice(8, 10)}/${k.slice(5, 7)} · visitas` });
    }
    const hours: Col[] = perHour.map((v, h) => ({ label: `${h}h`, value: v, tip: `${String(h).padStart(2, "0")}:00 às ${String(h).padStart(2, "0")}:59 · visitas` }));
    const peakH = hours.reduce((b, c, i) => (c.value > hours[b].value ? i : b), 0);
    const peakD = series.reduce((b, c, i) => (c.value > series[b].value ? i : b), 0);
    const highlights: { k: string; v: string; sub?: string }[] = [];
    const pgs = topN(pagesM, 1);
    if (pgs.length) highlights.push({ k: "Página mais vista", v: nomePagina(pgs[0].label), sub: `${pgs[0].value} ${pgs[0].value === 1 ? "visita" : "visitas"}` });
    if (hours[peakH]?.value > 0) highlights.push({ k: "Horário de pico", v: `${String(peakH).padStart(2, "0")}h`, sub: `${hours[peakH].value} ${hours[peakH].value === 1 ? "visita" : "visitas"} nesse horário` });
    if (series[peakD]?.value > 0) highlights.push({ k: "Melhor dia", v: series[peakD].label, sub: `${series[peakD].value} ${series[peakD].value === 1 ? "visita" : "visitas"}` });
    return {
      highlights,
      visits: rows.length, devices: uniq.size, recurringPct: pct(recurring, uniq.size), actions,
      avgActive: activeN ? Math.round(activeSum / activeN) : 0, mobile, desktop, series, hours,
      pages: topN(pagesM).map((x) => ({ ...x, label: nomePagina(x.label) })), cities: topN(cities), browsers: topN(browsers), sources: topN(sources),
    };
  }, [rows, devMap, days]);

  const tbl = (r: { label: string; value: number }[]) => r.map((x) => [x.label, String(x.value)]);
  return (
    <div className="space-y-5">
      <Hero visits={s.visits} label={days === 1 ? "hoje" : days > 0 ? `nos últimos ${days} dias` : "em todo o período"} devices={s.devices} recurringPct={s.recurringPct} actions={s.actions} highlights={s.highlights} live={!demo} />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Tile label="Aparelhos únicos" value={fmtN(s.devices)} />
        <Tile label="Aparelhos que voltaram" value={`${s.recurringPct}%`} hint="mais de 1 visita" />
        <Tile label="Tempo ativo médio" value={fmtDur(s.avgActive)} />
        <Tile label="Ações de interesse" value={fmtN(s.actions)} hint="demo, contato, link, formulário" />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <div className="lg:col-span-2">
          <ChartCard title="Visitas por dia" sub="Cada coluna é um dia" table={s.series.map((c) => [c.label, String(c.value)])}>
            <Columns data={s.series} aria="Visitas por dia" wide />
          </ChartCard>
        </div>
        <ChartCard title="Horário das visitas" sub="Horário de Brasília" table={s.hours.map((c) => [c.label, String(c.value)])}>
          <Columns data={s.hours} aria="Visitas por hora do dia" />
        </ChartCard>
        <ChartCard title="Páginas mais visitadas" sub="Visitas que passaram pela página" table={tbl(s.pages)}>
          <HBars rows={s.pages} unit="visitas" />
        </ChartCard>
        <ChartCard title="De onde vêm" sub="Cidade" table={tbl(s.cities)}>
          <HBars rows={s.cities} unit="visitas" />
        </ChartCard>
        <ChartCard title="Origem do acesso" sub="Site de onde o visitante veio" table={tbl(s.sources)}>
          <HBars rows={s.sources} unit="visitas" />
        </ChartCard>
        <ChartCard title="Celular × computador" sub="Aparelho usado na visita" table={[["Celular", String(s.mobile)], ["Computador", String(s.desktop)]]}>
          <SegBar items={[{ label: "Celular", value: s.mobile, color: "var(--s1)" }, { label: "Computador", value: s.desktop, color: "var(--s2)" }]} />
        </ChartCard>
        <ChartCard title="Navegadores" sub="Navegador usado na visita" table={tbl(s.browsers)}>
          <HBars rows={s.browsers} unit="visitas" />
        </ChartCard>
      </div>
      <Architecture />
    </div>
  );
}

/* ───────────────────────── Detalhe da visita ───────────────────────── */

function VisitDrawer({ s, dev, source, onClose, onOpenDevice }: { s: Session; dev: Device | undefined; source: Source; onClose: () => void; onOpenDevice: (id: string) => void }) {
  const [evs, setEvs] = useState<Ev[] | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    let alive = true;
    source.events(s.sid)
      .then((r) => alive && setEvs(r ?? []))
      .catch((e) => alive && setErr(String(e.message || e)));
    return () => { alive = false; };
  }, [s.sid, source]);
  useEffect(() => {
    const k = (e: any) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  const timeline = useMemo(() => (evs ? buildTimeline(evs) : []), [evs]);
  const pages = useMemo(() => (evs ? pagesFromEvents(evs) : s.summary?.pages ?? []), [evs, s.summary]);
  const top = s.summary?.interest ?? [];

  return createPortal(
    <div className="ea ea-portal">
    <div className="fixed inset-0 z-50 flex justify-end bg-black/50" style={{ zIndex: 9999 }} onClick={onClose}>
      <aside className="h-full w-full max-w-xl overflow-y-auto border-l border-border bg-background p-5 text-foreground" onClick={(e: any) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold">Visita de {F.full.format(new Date(s.started_at))}</h2>
            <p className="text-sm text-muted-foreground">
              {place(s)} · {s.visit_no ? `${s.visit_no}ª visita do aparelho` : "visita"} · sessão {s.sid.slice(0, 8)}
            </p>
          </div>
          <button type="button" onClick={onClose} className="rounded-full border border-border p-2 hover:bg-muted" aria-label="Fechar"><Ico n="close" size={14} /></button>
        </div>

        <div className="mb-4 ea-glass p-4 text-sm">
          <div className="mb-1 flex items-center justify-between">
            <span className="font-semibold">{kindIcon(s.device_kind)} Aparelho {dev ? devName(dev) : "não identificado"}</span>
            {dev && <button type="button" className="text-xs underline text-muted-foreground" onClick={() => onOpenDevice(dev.id)}>ver histórico</button>}
          </div>
          <p className="text-muted-foreground">{[dev?.model, dev?.os ?? s.os, dev?.browser ?? s.browser, dev?.screen].filter(Boolean).join(" · ")}</p>
          <p className="mt-1">
            <ConfPill s={s} />
            {s.match_reason ? <span className="text-muted-foreground"> · reconhecido por {s.match_reason}</span> : null}
          </p>
          <p className="text-muted-foreground">Origem: {s.referrer || "Direto"}{s.utm ? ` (utm: ${s.utm})` : ""}</p>
        </div>

        <div className="mb-4 grid grid-cols-3 gap-2 text-center text-sm">
          {[
            ["Duração", fmtDur(s.duration_s)], ["Tempo ativo", fmtDur(s.active_s)], ["Interesse", <EngPill key="i" s={s} />],
            ["Páginas", String(s.pages ?? "—")], ["Cliques", String(s.clicks ?? "—")], ["Ações", String(s.actions ?? "—")],
          ].map(([k, v], i) => (
            <div key={i} className="rounded-lg border border-border bg-card p-2">
              <div className="text-xs text-muted-foreground">{k}</div>
              <div className="font-semibold">{v}</div>
            </div>
          ))}
        </div>

        {pages.length > 0 && (
          <>
            <h3 className="mb-1 text-sm font-semibold">Navegação</h3>
            <table className="mb-4 w-full text-sm">
              <thead><tr className="text-left text-xs text-muted-foreground"><th>Página</th><th className="text-right">Tempo</th><th className="text-right">Rolagem</th></tr></thead>
              <tbody>
                {pages.map((p) => (
                  <tr key={p.p} className="border-t border-border">
                    <td className="py-1">{nomePagina(p.p)}{p.views > 1 ? ` ×${p.views}` : ""}</td>
                    <td className="py-1 text-right">{fmtDur(p.time)}</td>
                    <td className="py-1 text-right">{p.scroll ? `${p.scroll}%` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </>
        )}

        {top.length > 0 && (
          <>
            <h3 className="mb-1 text-sm font-semibold">Maiores interesses</h3>
            <ul className="mb-4 space-y-1 text-sm">
              {top.map((t) => (
                <li key={t.k}>
                  • {t.k} <span className="text-muted-foreground">— {[t.hover ? `${fmtDur(t.hover / 1000)} de foco` : "", t.clicks ? `${t.clicks} clique${t.clicks > 1 ? "s" : ""}` : ""].filter(Boolean).join(" · ")}</span>
                </li>
              ))}
            </ul>
          </>
        )}

        <h3 className="mb-1 text-sm font-semibold">Linha do tempo</h3>
        {err && <p className="text-sm text-muted-foreground">{err}</p>}
        {!evs && !err && <p className="text-sm text-muted-foreground">Carregando…</p>}
        {evs && !timeline.length && <p className="text-sm text-muted-foreground">Sem eventos (podem ter sido apagados pela retenção).</p>}
        <ol className="space-y-1 text-sm">
          {timeline.map((t, i) => (
            <li key={i} className={`flex gap-3 ${t.important ? "font-medium" : ""}`}>
              <span className="w-16 shrink-0 font-mono text-xs text-muted-foreground">{F.time.format(new Date(t.t))}</span>
              <span>{t.important ? <i className="ea-dot" style={{ display: "inline-block", marginRight: 8, background: "var(--s2)", animation: "none" }} aria-hidden="true" /> : null}{t.text}</span>
            </li>
          ))}
        </ol>
      </aside>
    </div>
    </div>,
    document.body
  );
}

/* ───────────────────────── Lista de visitas ───────────────────────── */

function VisitsTab({ rows, devMap, onOpen }: { rows: Session[]; devMap: Map<string, Device>; onOpen: (s: Session) => void }) {
  const [limit, setLimit] = useState(50);
  const narrow = useNarrow();
  if (!rows.length) return <p className="ea-glass p-8 text-center text-sm text-muted-foreground">Nenhuma visita com esses filtros.</p>;
  if (narrow) {
    return (
      <div className="ea-vlist">
        {rows.slice(0, limit).map((s) => {
          const d = s.device_id ? devMap.get(s.device_id) : undefined;
          const [dia, hora] = F.dateTime.format(new Date(s.started_at)).split(", ");
          return (
            <button key={s.sid} type="button" className="ea-vcard" onClick={() => onOpen(s)}>
              <span className="ea-vtop">
                {kindIcon(s.device_kind)}
                <span className="ea-vmain"><b>{devName(d)}{s.visit_no ? ` · ${s.visit_no}ª visita` : ""}</b><span>{place(s)}</span></span>
                <span className="ea-vtime"><b>{hora ?? dia}</b><span>{hora ? dia : ""}</span></span>
              </span>
              <span className="ea-vpills">
                {s.ended_at ? <EngPill s={s} /> : <Pill tone="blue">Em andamento</Pill>}
                <ConfPill s={s} />
                {s.ended_at && <span className="ea-vnum">{fmtDur(s.duration_s)} · {s.pages ?? 0} {(s.pages ?? 0) === 1 ? "pág." : "págs."} · {s.actions ?? 0} {(s.actions ?? 0) === 1 ? "ação" : "ações"}</span>}
              </span>
            </button>
          );
        })}
        {rows.length > limit && (
          <button type="button" onClick={() => setLimit(limit + 50)} className="ea-more">Mostrar mais ({rows.length - limit})</button>
        )}
      </div>
    );
  }
  return (
    <div className="ea-glass" style={{ overflow: "hidden" }}>
      <div className="overflow-x-auto">
        <table className="ea-table">
          <thead>
            <tr>
              <th>Quando</th><th>Aparelho</th><th>Local</th><th className="r">Duração</th>
              <th className="r">Págs.</th><th className="r">Ações</th><th>Interesse</th><th>Reconhecimento</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, limit).map((s) => {
              const d = s.device_id ? devMap.get(s.device_id) : undefined;
              const [dia, hora] = F.dateTime.format(new Date(s.started_at)).split(", ");
              return (
                <tr key={s.sid} tabIndex={0} onClick={() => onOpen(s)} onKeyDown={(e: any) => e.key === "Enter" && onOpen(s)}>
                  <td className="ea-when"><b>{hora ?? dia}</b><span>{hora ? dia : ""}{!s.ended_at ? " · em andamento" : ""}</span></td>
                  <td><span className="ea-dev">{kindIcon(s.device_kind)}{devName(d)}{s.visit_no ? <small>{s.visit_no}ª visita</small> : null}{d?.is_owner ? <small>seu</small> : null}</span></td>
                  <td className="text-muted-foreground" style={{ maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{place(s)}</td>
                  <td className="r">{s.ended_at ? fmtDur(s.duration_s) : "—"}</td>
                  <td className="r">{s.pages ?? "—"}</td>
                  <td className="r">{s.actions ?? "—"}</td>
                  <td>{s.ended_at ? <EngPill s={s} /> : <span className="text-muted-foreground">—</span>}</td>
                  <td><ConfPill s={s} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {rows.length > limit && (
        <div className="border-t border-border p-3 text-center">
          <button type="button" onClick={() => setLimit(limit + 50)} className="rounded-full border border-border px-4 py-1.5 text-sm hover:bg-muted">Mostrar mais ({rows.length - limit})</button>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Aparelhos ───────────────────────── */

function DeviceRow({ d, source, onSave, onOpenSession, focus }: { d: Device; source: Source; onSave: (id: string, patch: Partial<Pick<Device, "alias" | "notes" | "is_owner">>) => Promise<void>; onOpenSession: (sid: string) => void; focus: boolean }) {
  const [open, setOpen] = useState(focus);
  const [alias, setAlias] = useState(d.alias ?? "");
  const [notes, setNotes] = useState(d.notes ?? "");
  const [hist, setHist] = useState<Session[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open || hist) return;
    source.history(d.id).then((r) => setHist(r ?? [])).catch(() => setHist([]));
  }, [open, hist, d.id, source]);

  const save = async (patch: Partial<Pick<Device, "alias" | "notes" | "is_owner">>) => {
    setBusy(true);
    try { await onSave(d.id, patch); } finally { setBusy(false); }
  };

  return (
    <div id={`dev-${d.id}`} className={`ea-glass ${focus ? "ea-focus" : ""}`}>
      <button type="button" onClick={() => setOpen(!open)} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 p-4 text-left">
        <span className="font-semibold text-foreground">{kindIcon(d.device_kind)} Aparelho #{d.num}{d.alias ? ` · “${d.alias}”` : ""}</span>
        {d.is_owner && <span className="rounded-full border border-border px-2 text-xs">meu aparelho</span>}
        <span className="text-sm text-muted-foreground">{[d.model, d.os, d.browser].filter(Boolean).join(" · ")}</span>
        <span className="ml-auto text-sm text-muted-foreground">{d.visits} visita{d.visits === 1 ? "" : "s"} · última {rel(d.last_seen)}</span>
      </button>
      {open && (
        <div className="space-y-4 border-t border-border p-4 text-sm">
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="text-xs text-muted-foreground">Nome do aparelho</span>
              <input value={alias} onChange={(e: any) => setAlias(e.target.value)} onBlur={() => alias !== (d.alias ?? "") && save({ alias: alias.trim() || null })}
                     placeholder="ex.: iPhone da Maria" maxLength={60} className="mt-1 w-full rounded-md border border-border bg-background px-3 py-1.5" />
            </label>
            <label className="block">
              <span className="text-xs text-muted-foreground">Anotações</span>
              <input value={notes} onChange={(e: any) => setNotes(e.target.value)} onBlur={() => notes !== (d.notes ?? "") && save({ notes: notes.trim() || null })}
                     placeholder="ex.: recrutador da empresa X" maxLength={200} className="mt-1 w-full rounded-md border border-border bg-background px-3 py-1.5" />
            </label>
          </div>
          <label className="flex items-center gap-2">
            <input type="checkbox" checked={d.is_owner} disabled={busy} onChange={(e: any) => save({ is_owner: e.target.checked })} />
            <span>Este é o <b>meu</b> aparelho <span className="text-muted-foreground">(sem mensagens no Telegram; some das estatísticas se “Ocultar meus aparelhos” estiver ligado)</span></span>
          </label>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-muted-foreground sm:grid-cols-3">
            <div><dt className="text-xs">Primeira visita</dt><dd className="text-foreground">{F.full.format(new Date(d.first_seen))}</dd></div>
            <div><dt className="text-xs">Última visita</dt><dd className="text-foreground">{F.full.format(new Date(d.last_seen))}</dd></div>
            <div><dt className="text-xs">Último local</dt><dd className="text-foreground">{place({ city: d.last_city, region: d.last_region, country: d.last_country })}</dd></div>
            <div><dt className="text-xs">Tela</dt><dd className="text-foreground">{d.screen ?? "—"}</dd></div>
            <div><dt className="text-xs">Placa de vídeo</dt><dd className="truncate text-foreground" title={d.gpu ?? ""}>{d.gpu ?? "—"}</dd></div>
            <div><dt className="text-xs">Fuso · idioma</dt><dd className="text-foreground">{[d.tz, d.lang].filter(Boolean).join(" · ") || "—"}</dd></div>
            <div><dt className="text-xs">Navegadores / redes vistos</dt><dd className="text-foreground">{d.vids?.length ?? 0} / {d.ip_hashes?.length ?? 0}</dd></div>
          </dl>
          <div>
            <h4 className="mb-1 font-semibold text-foreground">Histórico de visitas</h4>
            {!hist && <p className="text-muted-foreground">Carregando…</p>}
            {hist && !hist.length && <p className="text-muted-foreground">Sem visitas registradas (podem ter sido apagadas pela retenção).</p>}
            {hist && hist.length > 0 && (
              <ul className="divide-y divide-border rounded-lg border border-border">
                {hist.map((s) => (
                  <li key={s.sid}>
                    <button type="button" onClick={() => onOpenSession(s.sid)} className="flex w-full flex-wrap items-center gap-x-4 px-3 py-2 text-left hover:bg-muted/60">
                      <span>{F.full.format(new Date(s.started_at))}</span>
                      <span className="text-muted-foreground">{place(s)}</span>
                      <span className="ml-auto text-muted-foreground">{s.ended_at ? `${fmtDur(s.duration_s)} · ${s.pages ?? 0} págs. · ${s.actions ?? 0} ações` : "em andamento"}</span>
                      <ConfPill s={s} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/* ───────────────────────── Painel ───────────────────────── */

export type PanelProps = {
  source: Source;
  /** Chamado quando a fonte avisa que a sessão expirou (só no /admin). */
  onUnauthorized?: () => void;
  /** Botões extras no cabeçalho (ex.: "Sair"). */
  actions?: ReactNode;
  /** Modo demonstração: aviso de dados fictícios e sem atualização automática. */
  demo?: boolean;
  /** Lê ?sid= da URL para abrir uma visita direto (link do Telegram). */
  deepLink?: boolean;
  /** Agente de IA ("Pergunte ao EspIAn"). Sem ele, a aba não aparece. */
  agent?: { run: AskAgent; suggestions: string[] };
};

export function EspianPanel({ source, onUnauthorized, actions, demo = false, deepLink = false, agent }: PanelProps) {
  const [tab, setTab] = useState<"overview" | "visits" | "devices" | "ask">("overview");
  const [period, setPeriod] = useState("30");
  const [sessions, setSessions] = useState<Session[]>([]);
  const [devices, setDevices] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [hideOwner, setHideOwner] = useState(true);
  const [deviceId, setDeviceId] = useState("all");
  const [kind, setKind] = useState("all");
  const [onlyActions, setOnlyActions] = useState(false);
  const [q, setQ] = useState("");
  const [openSid, setOpenSid] = useState<string | null>(() => {
    if (!deepLink) return null;
    try { return new URLSearchParams(location.search).get("sid"); } catch { return null; }
  });
  const [focusDev, setFocusDev] = useState<string | null>(null);
  const [openSession, setOpenSession] = useState<Session | null>(null);

  const days = PERIODS.find((p) => p.id === period)?.days ?? 30;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await source.list(days);
      setSessions(r.sessions ?? []);
      setDevices(r.devices ?? []);
      setError("");
    } catch (e: any) {
      const msg = String(e?.message || e);
      if (/expirada/i.test(msg) && onUnauthorized) onUnauthorized(); else setError(msg);
    } finally {
      setLoading(false);
    }
  }, [days, source, onUnauthorized]);

  useEffect(() => { load(); }, [load]);
  // Atualização automática a cada 60 s — só no painel real
  useEffect(() => {
    if (demo) return;
    const t = setInterval(load, 60000);
    return () => clearInterval(t);
  }, [load, demo]);

  const devMap = useMemo(() => new Map(devices.map((d) => [d.id, d])), [devices]);

  // Abre a visita pedida em ?sid= (ou clicada no histórico do aparelho)
  useEffect(() => {
    if (!openSid) { setOpenSession(null); return; }
    const hit = sessions.find((s) => s.sid === openSid);
    if (hit) { setOpenSession(hit); return; }
    source.session(openSid).then((r) => setOpenSession(r ?? null)).catch(() => setOpenSession(null));
  }, [openSid, sessions, source]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return sessions.filter((s) => {
      const d = s.device_id ? devMap.get(s.device_id) : undefined;
      if (hideOwner && d?.is_owner) return false;
      if (deviceId !== "all" && s.device_id !== deviceId) return false;
      if (kind !== "all" && s.device_kind !== kind) return false;
      if (onlyActions && !((s.actions ?? 0) > 0)) return false;
      if (needle) {
        const hay = [s.city, s.region, s.country, s.browser, s.os, s.referrer, d?.alias, d?.model, d ? `#${d.num}` : "", ...(s.summary?.pages?.map((p) => p.p) ?? [])]
          .filter(Boolean).join(" ").toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [sessions, devMap, hideOwner, deviceId, kind, onlyActions, q]);

  const saveDevice = useCallback(async (id: string, patch: DevicePatch) => {
    try {
      const r = await source.saveDevice(id, patch);
      if (r) setDevices((prev) => prev.map((d) => (d.id === id ? { ...d, ...r } : d)));
    } catch (e: any) {
      setError(String(e?.message || e));
    }
  }, [source]);

  const visibleDevices = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return devices.filter((d) => {
      if (hideOwner && d.is_owner) return false;
      if (kind !== "all" && d.device_kind !== kind) return false;
      if (!needle) return true;
      return [d.alias, d.notes, d.model, d.os, d.browser, d.last_city, `#${d.num}`].filter(Boolean).join(" ").toLowerCase().includes(needle);
    });
  }, [devices, hideOwner, kind, q]);

  const TABS: [typeof tab, string, number?][] = [["overview", "Visão geral"], ["visits", "Visitas", rows.length], ["devices", "Aparelhos", visibleDevices.length], ...(agent ? [["ask", "Pergunte à IA"] as [typeof tab, string]] : [])];
  const TAB_ICON: Record<string, string> = { overview: "grid", visits: "list", devices: "phone", ask: "chat" };
  const sel = "text-sm";

  return (
    <div className={`text-foreground${demo ? "" : " ea-appmode"}`}>
      <header className="ea-header">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-3 px-4 py-3">
          <h1 className="ea-brand"><Logo /> <span>Esp<i>IA</i>n</span> <span className="text-sm font-normal text-muted-foreground ea-hide-sm" style={{ letterSpacing: 0 }}>painel</span></h1>
          {demo && <span className="ea-badge"><Ico n="lock" size={12} /> Dados artificiais para preservar os verdadeiros visitantes do site</span>}
          <div className="ml-auto flex flex-wrap items-center gap-2 text-sm">
            <button type="button" onClick={load} className="border border-border" aria-label="Atualizar"><span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}><Ico n="refresh" size={13} /> <span className="ea-hide-sm">Atualizar</span></span></button>
            {actions}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-4 px-4 py-5">
        {/* Filtros: uma barra só, acima de tudo; valem para todas as abas */}
        <div className="ea-toolbar ea-glass">
          <div className="ea-seg" role="group" aria-label="Período">
            {PERIODS.map((p) => (
              <button key={p.id} type="button" aria-pressed={period === p.id} className={`ea-segb ${period === p.id ? "on" : ""}`} onClick={() => setPeriod(p.id)}>{p.label}</button>
            ))}
          </div>
          <label className="ea-search"><Ico n="search" size={15} />
            <input value={q} onChange={(e: any) => setQ(e.target.value)} placeholder="Buscar cidade, página, aparelho…" aria-label="Buscar" />
          </label>
          <select aria-label="Aparelho" value={deviceId} onChange={(e: any) => setDeviceId(e.target.value)} className={sel}>
            <option value="all">Todos os aparelhos</option>
            {devices.map((d) => <option key={d.id} value={d.id}>{kindChar(d.device_kind)} · {devName(d)}{d.model ? ` — ${d.model}` : ""}</option>)}
          </select>
          <div className="ea-seg" role="group" aria-label="Tipo de aparelho">
            {([["all", "Todos"], ["mobile", "Celular"], ["desktop", "Computador"]] as const).map(([id, label]) => (
              <button key={id} type="button" aria-pressed={kind === id} className={`ea-segb ${kind === id ? "on" : ""}`} onClick={() => setKind(id)}>{label}</button>
            ))}
          </div>
          <label className="ea-switch"><input type="checkbox" checked={onlyActions} onChange={(e: any) => setOnlyActions(e.target.checked)} /> Só com ações de interesse</label>
          <label className="ea-switch"><input type="checkbox" checked={hideOwner} onChange={(e: any) => setHideOwner(e.target.checked)} /> Ocultar meus aparelhos</label>
        </div>

        <nav className="ea-tabs" role="tablist">
          {TABS.map(([id, label, count]) => (
            <button key={id} role="tab" aria-selected={tab === id} type="button" onClick={() => { setTab(id); try { window.scrollTo({ top: 0 }); } catch {} }}
                    className={`ea-tab ${tab === id ? "on" : ""}`}>
              <span className="ea-tabico"><Ico n={TAB_ICON[id]} size={22} /></span>
              <span className="ea-tablabel">{label}</span>
              {count != null && <span className="ea-tabcount">{count}</span>}
            </button>
          ))}
        </nav>

        {error && <p role="alert" className="ea-glass flex items-center gap-2 p-3 text-sm" style={{ color: "#ffb48a" }}><Ico n="alert" size={16} /> {error}</p>}
        {!demo && !loading && !error && !sessions.length && !devices.length && (
          <p className="rounded-md border border-border bg-card p-3 text-sm text-muted-foreground">
            Nenhum dado ainda. Se já houve visitas, confira se o e-mail da função <code>is_espian_admin()</code> no Supabase é o mesmo deste login.
          </p>
        )}

        <div style={{ opacity: loading ? 0.6 : 1, transition: "opacity .15s" }}>
          {tab === "overview" && <Overview rows={rows} devMap={devMap} days={days} demo={demo} />}
          {tab === "visits" && <VisitsTab rows={rows} devMap={devMap} onOpen={(s) => setOpenSid(s.sid)} />}
          {tab === "ask" && agent && <EspianAsk agent={agent.run} suggestions={agent.suggestions} demo={demo} />}
          {tab === "devices" && (
            <div className="space-y-3">
              {!visibleDevices.length && <p className="ea-glass p-8 text-center text-sm text-muted-foreground">Nenhum aparelho com esses filtros.</p>}
              {visibleDevices.map((d) => (
                <DeviceRow key={d.id} d={d} source={source} focus={focusDev === d.id} onSave={saveDevice} onOpenSession={(sid) => setOpenSid(sid)} />
              ))}
            </div>
          )}
        </div>

        <footer className="ea-foot">
          EspIAn · painel de análise de visitas do portfólio do Weliton
        </footer>
      </main>

      {openSession && (
        <VisitDrawer
          s={openSession}
          dev={openSession.device_id ? devMap.get(openSession.device_id) : undefined}
          source={source}
          onClose={() => setOpenSid(null)}
          onOpenDevice={(id) => { setOpenSid(null); setFocusDev(id); setTab("devices"); }}
        />
      )}
    </div>
  );
}

/* ───────────────────────── Casca com tema próprio ───────────────────────── */
// Tudo vive dentro de .ea, então não mexe no resto do site.
export function EspianShell({ embedded = false, children }: { embedded?: boolean; children: ReactNode }) {
  return (
    <div className={`ea${embedded ? " ea-embedded" : ""}`}>
      <style>{CSS}</style>
      {children}
    </div>
  );
}