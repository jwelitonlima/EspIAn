// src/components/espian/EspianAsk.tsx — aba "Pergunte à IA" do painel.
// No /admin real, quem responde é o Gemini (api/agent.ts), usando ferramentas de leitura.
// Na demo pública, as respostas são EXEMPLOS calculados no navegador sobre os dados fictícios (sem IA, sem rede).

import { useEffect, useRef, useState } from "react";

export type AskMsg = { role: "user" | "model"; text: string };
export type AskTool = { name: string; args: unknown };
export type AskAgent = (history: AskMsg[]) => Promise<{ answer: string; tools: AskTool[]; model?: string; ms?: number; note?: string }>;

type Turn = { role: "user" | "model"; text: string; tools?: AskTool[]; model?: string; ms?: number; note?: string; error?: boolean };

const ASK_CSS = `
.ea .ask{display:flex;flex-direction:column;gap:16px;padding:clamp(18px,3vw,28px)}
.ea .ask-head{display:flex;flex-direction:column;gap:6px}
.ea .ask-head h2{font-size:clamp(24px,3.4vw,34px);font-weight:800;letter-spacing:-.045em;line-height:1.05;margin:0}
.ea .ask-note{font-size:14px;line-height:1.55;color:var(--ea-muted);max-width:64ch}
.ea .ask-flow{display:flex;flex-wrap:wrap;gap:8px;align-items:center;font-size:12px;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:var(--ea-muted)}
.ea .ask-flow span{padding:5px 12px;border-radius:999px;background:rgba(255,255,255,.07);border:1px solid var(--ea-line);color:var(--ea-fg)}
.ea .ask-flow i{font-style:normal;color:var(--s2)}
.ea .ask-chips{display:flex;flex-wrap:wrap;gap:8px}
.ea .ask-chip{padding:8px 15px;border:1px solid var(--ea-line);border-radius:999px;font-size:13px;font-weight:500;color:var(--ea-fg);background:rgba(255,255,255,.05)}
.ea .ask-chip:hover{background:rgba(255,255,255,.12)}
.ea .ask-chip:disabled{opacity:.5;cursor:default}
.ea .ask-log{display:flex;flex-direction:column;gap:10px;min-height:120px;max-height:56vh;overflow-y:auto;padding-right:2px}
.ea .ask-msg{max-width:min(660px,92%);padding:11px 15px;border-radius:20px;font-size:14.5px;line-height:1.55;white-space:pre-wrap;word-break:break-word;animation:ea-rise .3s cubic-bezier(.2,.7,.2,1) both}
.ea .ask-msg.user{align-self:flex-end;background:var(--ea-accent);color:#fff;border-bottom-right-radius:6px}
.ea .ask-msg.model{align-self:flex-start;background:#262629;border-bottom-left-radius:6px}
.ea .ask-msg.err{box-shadow:0 0 0 1px rgba(255,106,26,.7) inset}
.ea .ask-tools{display:block;margin-top:9px;padding-top:7px;border-top:1px solid rgba(255,255,255,.1);font:11.5px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--ea-muted);white-space:normal}
.ea .ask-form{display:flex;gap:8px;padding:6px;border-radius:999px;background:rgba(255,255,255,.07);border:1px solid var(--ea-line)}
.ea .ask-form input{flex:1;min-width:0;padding:10px 16px;border-radius:999px;border:0;background:transparent;font-size:14.5px}
.ea .ask-form input:focus-visible{box-shadow:none}
.ea .ask-form button{padding:10px 20px;border-radius:999px;font-size:14px;font-weight:600;background:#f5f5f7;color:#000}
.ea .ask-form button:disabled{opacity:.4;cursor:default}
`;

const fmtArgs = (a: unknown) => {
  const o = (a ?? {}) as Record<string, unknown>;
  return Object.entries(o).map(([k, v]) => `${k}=${String(v)}`).join(", ");
};

export function EspianAsk({ agent, suggestions, demo = false }: { agent: AskAgent; suggestions: string[]; demo?: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement | null>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: "nearest" }); }, [turns, busy]);

  const send = async (q: string) => {
    const pergunta = q.trim();
    if (!pergunta || busy) return;
    const base: Turn[] = [...turns.filter((t) => !t.error), { role: "user", text: pergunta }];
    setTurns(base);
    setText("");
    setBusy(true);
    try {
      const r = await agent(base.map(({ role, text }) => ({ role, text })));
      setTurns([...base, { role: "model", text: r.answer, tools: r.tools, model: r.model, ms: r.ms, note: r.note }]);
    } catch (e: any) {
      setTurns([...base, { role: "model", text: String(e?.message || "Não foi possível responder agora."), error: true }]);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="ea-glass ask">
      <style>{ASK_CSS}</style>
      <div className="ask-head">
        <h2>Pergunte ao EspIAn.</h2>
        <span className="ask-note">
          {demo
            ? "Exemplo: respostas calculadas sobre os dados fictícios, sem IA. No painel real, quem responde é o Gemini, com as mesmas ferramentas."
            : "Gemini com ferramentas de leitura. Os números vêm do código; a IA só explica."}
        </span>
      </div>

      <div className="ask-chips">
        {suggestions.map((s) => <button key={s} type="button" className="ask-chip" disabled={busy} onClick={() => send(s)}>{s}</button>)}
      </div>

      <div className="ask-flow" aria-label="Como o agente responde">
        <span>Você pergunta</span><i>→</i><span>A IA escolhe as ferramentas</span><i>→</i><span>O código calcula</span><i>→</i><span>A IA explica</span>
      </div>

      <div className="ask-log" aria-live="polite">
        {!turns.length && (
          <div className="ask-msg model">
            {demo
              ? "Oi! Eu sou o analista do EspIAn. Aqui, neste exemplo, respondo com os dados fictícios, sem IA. Toque em uma das perguntas acima."
              : "Oi! Eu sou o analista do EspIAn, um agente de IA que consulta os dados do seu painel por ferramentas de leitura. Posso resumir um período, mostrar as páginas mais vistas, o que mais despertou interesse, as visitas em destaque e comparar duas semanas. Os números vêm do código; eu só explico. Por onde quer começar?"}
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`ask-msg ${t.role}${t.error ? " err" : ""}`}>
            {t.text}
            {((t.tools && t.tools.length > 0) || t.model) && (
              <span className="ask-tools">
                {t.tools && t.tools.length > 0 ? `Ferramentas consultadas: ${t.tools.map((x) => `${x.name}(${fmtArgs(x.args)})`).join(" · ")}` : "Sem consulta aos dados"}
                {t.model ? ` — ${t.model}${typeof t.ms === "number" ? `, ${(t.ms / 1000).toFixed(1).replace(".", ",")} s` : ""}` : ""}
                {t.note ? ` — ${t.note}` : ""}
              </span>
            )}
          </div>
        ))}
        {busy && <div className="ask-msg model">Consultando os dados…</div>}
        <div ref={end} />
      </div>

      <form className="ask-form" onSubmit={(e) => { e.preventDefault(); send(text); }}>
        <input value={text} onChange={(e: any) => setText(e.target.value)} maxLength={600} placeholder={demo ? "Neste exemplo, use as perguntas sugeridas" : "Ex.: quais páginas mais interessaram esta semana?"} aria-label="Pergunta" disabled={demo && false} />
        <button type="submit" disabled={busy || !text.trim()}>Perguntar</button>
      </form>
    </section>
  );
}
