// src/components/espian/EspianAsk.tsx — aba "Pergunte à IA" do painel.
// No /admin real, quem responde é o Gemini (api/agent.ts), usando ferramentas de leitura.
// Na demo pública, as respostas são EXEMPLOS calculados no navegador sobre os dados fictícios (sem IA, sem rede).

import { useEffect, useRef, useState } from "react";
import { Emoji } from "../Emoji";

export type AskMsg = { role: "user" | "model"; text: string };
export type AskTool = { name: string; args: unknown };
export type AskAgent = (history: AskMsg[]) => Promise<{ answer: string; tools: AskTool[]; model?: string; ms?: number; note?: string }>;

type Turn = { role: "user" | "model"; text: string; tools?: AskTool[]; model?: string; ms?: number; note?: string; error?: boolean };

const ASK_CSS = `
.ea .ask{display:flex;flex-direction:column;gap:14px;padding:18px}
.ea .ask-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 12px}
.ea .ask-head h2{font-size:16px;font-weight:600;letter-spacing:-.01em;margin:0}
.ea .ask-note{font-size:12px;color:var(--ea-muted)}
.ea .ask-chips{display:flex;flex-wrap:wrap;gap:8px}
.ea .ask-chip{padding:6px 12px;border:1px solid var(--ea-line);border-radius:999px;font-size:13px;color:var(--ea-fg);background:rgba(255,255,255,.04)}
.ea .ask-chip:hover{background:rgba(255,255,255,.09)}
.ea .ask-chip:disabled{opacity:.5;cursor:default}
.ea .ask-log{display:flex;flex-direction:column;gap:10px;min-height:120px;max-height:52vh;overflow-y:auto;padding-right:2px}
.ea .ask-msg{max-width:min(640px,92%);padding:10px 13px;border-radius:14px;font-size:14px;line-height:1.55;white-space:pre-wrap;word-break:break-word}
.ea .ask-msg.user{align-self:flex-end;background:linear-gradient(135deg,rgba(57,135,229,.5),rgba(98,80,214,.45));border-bottom-right-radius:4px}
.ea .ask-msg.model{align-self:flex-start;background:rgba(255,255,255,.06);border:1px solid var(--ea-line);border-bottom-left-radius:4px}
.ea .ask-msg.err{border-color:rgba(217,89,38,.6)}
.ea .ask-tools{display:block;margin-top:8px;padding-top:6px;border-top:1px solid var(--ea-line);font:11.5px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:var(--ea-muted);white-space:normal}
.ea .ask-form{display:flex;gap:8px}
.ea .ask-form input{flex:1;min-width:0;padding:9px 12px;border-radius:10px;border:1px solid var(--ea-line);font-size:14px}
.ea .ask-form button{padding:9px 16px;border-radius:10px;font-size:14px;font-weight:500;background:linear-gradient(135deg,#3987e5,#6250d6);color:#fff}
.ea .ask-form button:disabled{opacity:.5;cursor:default}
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
        <h2><Emoji char="🤖" /> Pergunte ao EspIAn</h2>
        <span className="ask-note">
          {demo
            ? "Exemplo: respostas calculadas sobre os dados fictícios, sem IA. No painel real, quem responde é o Gemini, com as mesmas ferramentas."
            : "Gemini com ferramentas de leitura. Os números vêm do código; a IA só explica."}
        </span>
      </div>

      <div className="ask-chips">
        {suggestions.map((s) => <button key={s} type="button" className="ask-chip" disabled={busy} onClick={() => send(s)}>{s}</button>)}
      </div>

      <div className="ask-log" aria-live="polite">
        {!turns.length && <p className="ask-note">Escolha uma pergunta acima ou escreva a sua.</p>}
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
