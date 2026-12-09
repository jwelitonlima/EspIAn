// api/_limite.ts — limite de requisições guardado no Supabase (o "_" impede a Vercel de expor como rota).
//
// Por que no banco: o limite em memória vale só para uma instância da função. A Vercel abre várias
// instâncias, então quem insiste consegue passar do limite. Aqui o contador é único para todas.
//
// Usa a função public.espian_rate_limit (só a service_role pode executar) e a tabela
// public.espian_rate_limits. O IP nunca é gravado: vira um hash com segredo.
import { createHash } from "crypto";
import type { VercelRequest } from "@vercel/node";

const SB_URL = (process.env.SUPABASE_URL ?? "").trim().replace(/\/rest\/v1\/?$/, "").replace(/\/+$/, "");
const SB_KEY = process.env.SUPABASE_SERVICE_KEY ?? "";
const SEGREDO = process.env.ESPIAN_SALT || SB_KEY || "limite";

const sbHeaders: Record<string, string> = SB_KEY.startsWith("sb_")
  ? { apikey: SB_KEY, "Content-Type": "application/json" }
  : { apikey: SB_KEY, Authorization: `Bearer ${SB_KEY}`, "Content-Type": "application/json" };

/** IP do visitante. Na Vercel, o primeiro valor de x-forwarded-for é preenchido pela própria plataforma. */
export function ipDaRequisicao(req: VercelRequest): string {
  const xff = String(req.headers["x-forwarded-for"] ?? "").split(",")[0]?.trim();
  return xff || String(req.headers["x-real-ip"] ?? "") || req.socket?.remoteAddress || "desconhecido";
}

/** Hash curto do IP com segredo (IPv6 reduzido ao prefixo /64). Nunca guarde o IP puro. */
export function hashDoIp(ip: string): string {
  const norm = ip.includes(":") ? ip.split(":").slice(0, 4).join(":") : ip;
  return createHash("sha256").update(`${SEGREDO}|ip|${norm}`).digest("hex").slice(0, 20);
}

/**
 * Soma 1 no contador da chave e diz se passou do limite.
 * Retorna true quando a requisição deve ser BLOQUEADA.
 * Se o Supabase falhar, libera (fail-open) para o site não cair junto; o limite em memória continua valendo.
 */
export async function passouDoLimite(chave: string, maximo: number, janelaSegundos: number): Promise<boolean> {
  if (!SB_URL || !SB_KEY) return false;
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/espian_rate_limit`, {
      method: "POST",
      headers: sbHeaders,
      body: JSON.stringify({ p_chave: chave, p_max: maximo, p_janela_s: janelaSegundos }),
    });
    if (!r.ok) {
      console.error("[limite] Supabase respondeu", r.status);
      return false;
    }
    return (await r.json()) === true;
  } catch {
    console.error("[limite] falha ao consultar o Supabase");
    return false;
  }
}

/** Data de hoje no fuso de Teresina, para limites diários (ex.: "2026-12-09"). */
export function hojeBR(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Fortaleza" }).format(new Date());
}
