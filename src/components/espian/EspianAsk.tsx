// src/components/espian/EspianAsk.tsx — aba "Pergunte ao EspIAn": conversa no estilo do Mensagens (iMessage).
// Mesmo componente no /admin (agente real, Gemini) e na demo do portfólio (respostas calculadas, sem IA).

import { useEffect, useRef, useState } from "react";

export type AskMsg = { role: "user" | "model"; text: string };
export type AskTool = { name: string; args: unknown };
export type AskAgent = (history: AskMsg[]) => Promise<{ answer: string; tools: AskTool[]; model?: string; ms?: number; note?: string }>;

type Turn = { role: "user" | "model"; text: string; tools?: AskTool[]; model?: string; ms?: number; note?: string; error?: boolean };

const ASK_CSS = `
.ea .ask{display:flex;flex-direction:column;gap:18px;padding:clamp(18px,3vw,28px)}
.ea .ask-head{display:flex;flex-direction:column;gap:6px}
.ea .ask-head h2{font-size:clamp(24px,3.4vw,34px);font-weight:800;letter-spacing:-.045em;line-height:1.05;margin:0}
.ea .ask-note{font-size:14px;line-height:1.55;color:var(--ea-muted);max-width:64ch}
.ea .ask-chips{display:flex;flex-wrap:wrap;gap:8px}
.ea .ask-chip{padding:8px 15px;border:1px solid rgba(10,132,255,.55);border-radius:999px;font-size:13px;font-weight:500;color:#64b5ff;background:transparent}
.ea .ask-chip:hover{background:rgba(10,132,255,.14)}
.ea .ask-chip:disabled{opacity:.45;cursor:default}

/* Janela de conversa */
.ea .ask-phone{--chat-bg:#000;display:flex;flex-direction:column;overflow:hidden;border-radius:30px;border:1px solid var(--ea-line);background:var(--chat-bg)}
.ea .ask-contact{display:flex;flex-direction:column;align-items:center;gap:3px;padding:14px 16px 12px;border-bottom:1px solid rgba(255,255,255,.08);background:rgba(28,28,30,.7)}
.ea .ask-avatar{display:grid;place-items:center;width:46px;height:46px;border-radius:50%;background:linear-gradient(160deg,#6fb4ff,#0a60d6);box-shadow:0 0 0 1px rgba(255,255,255,.16) inset}
.ea .ask-contact b{font-size:12px;font-weight:600;letter-spacing:-.01em}
.ea .ask-contact span{font-size:11px;color:#8e8e93}
.ea .ask-log{display:flex;flex-direction:column;min-height:300px;max-height:56vh;overflow-y:auto;padding:14px 20px 8px}
.ea .ask-time{text-align:center;font-size:11px;color:#8e8e93;margin:4px 0 12px}
.ea .ask-time b{font-weight:600}
.ea .ask-row{display:flex;flex-direction:column;margin-top:3px;max-width:min(560px,78%)}
.ea .ask-row.user{align-self:flex-end;align-items:flex-end}
.ea .ask-row.model{align-self:flex-start;align-items:flex-start}
.ea .ask-row.first{margin-top:12px}
.ea .ask-row.tail{margin-bottom:6px}

/* Balão (rabinho no último de cada sequência, como no iMessage) */
.ea .ask-msg{--b:#262629;position:relative;padding:8px 14px;border-radius:1.15rem;background:var(--b);color:#fff;font-size:15.5px;line-height:1.32;white-space:pre-wrap;word-break:break-word;animation:ea-rise .28s cubic-bezier(.2,.7,.2,1) both}
.ea .ask-msg.user{--b:#0a84ff}
.ea .ask-msg.err{--b:#4a2320;color:#ffc2b8}
.ea .ask-msg.tail::before,.ea .ask-msg.tail::after{content:"";position:absolute;bottom:-.1rem;height:1rem}
.ea .ask-msg.user.tail::before{right:-.35rem;border-right:1rem solid var(--b);border-bottom-left-radius:.8rem .7rem;transform:translate(0,-.1rem)}
.ea .ask-msg.user.tail::after{right:-40px;width:10px;background:var(--chat-bg);border-bottom-left-radius:.5rem;transform:translate(-30px,-2px)}
.ea .ask-msg.model.tail::before{left:-.35rem;border-left:1rem solid var(--b);border-bottom-right-radius:.8rem .7rem;transform:translate(0,-.1rem)}
.ea .ask-msg.model.tail::after{left:20px;width:10px;background:var(--chat-bg);border-bottom-right-radius:.5rem;transform:translate(-30px,-2px)}
.ea .ask-meta{margin:5px 6px 0;font-size:11px;line-height:1.45;color:#8e8e93;word-break:break-word}
.ea .ask-status{align-self:flex-end;margin:2px 6px 6px;font-size:11px;font-weight:500;color:#8e8e93}
.ea .ask-typing{display:inline-flex;gap:5px;align-items:center;padding:13px 15px}
.ea .ask-typing i{width:8px;height:8px;border-radius:50%;background:#8e8e93;animation:ask-dot 1.3s ease-in-out infinite}
.ea .ask-typing i:nth-child(2){animation-delay:.18s}
.ea .ask-typing i:nth-child(3){animation-delay:.36s}
@keyframes ask-dot{0%,60%,100%{opacity:.35;transform:translateY(0)}30%{opacity:1;transform:translateY(-3px)}}

/* Campo de mensagem */
.ea .ask-form{display:flex;align-items:center;gap:8px;margin:6px 14px 14px;padding:4px 4px 4px 16px;border-radius:999px;border:1px solid rgba(255,255,255,.22)}
.ea .ask-form:focus-within{border-color:rgba(255,255,255,.4)}
.ea .ask-form input{flex:1;min-width:0;padding:8px 0;border:0;background:transparent;font-size:15.5px;box-shadow:none}
.ea .ask-form input:focus-visible{box-shadow:none}
.ea .ask-send{display:grid;place-items:center;flex:none;width:32px;height:32px;border-radius:50%;background:#0a84ff;color:#fff;transition:opacity .15s,transform .15s}
.ea .ask-send:disabled{opacity:0;transform:scale(.6);cursor:default}
.ea .ask-cap{font-size:12px;line-height:1.5;color:var(--ea-muted);text-align:center}
@media (max-width:640px){
  .ea .ask{padding:16px;gap:14px}
  .ea .ask-chips{flex-wrap:nowrap;overflow-x:auto;margin:0 -16px;padding:2px 16px 4px;scrollbar-width:none}
  .ea .ask-chips::-webkit-scrollbar{display:none}
  .ea .ask-chip{flex:none;padding:10px 16px;font-size:14px}
  .ea .ask-phone{border-radius:24px}
  .ea .ask-log{min-height:320px;max-height:58vh;max-height:58dvh;padding:12px 14px 6px}
  .ea .ask-row{max-width:88%}
  .ea .ask-form{margin:6px 10px 10px}
  .ea .ask-form input{font-size:16px}
  .ea .ask-send{width:34px;height:34px}
}
`;

const fmtArgs = (a: unknown) => {
  const o = (a ?? {}) as Record<string, unknown>;
  return Object.entries(o).map(([k, v]) => `${k}=${String(v)}`).join(", ");
};
const hora = (t: number) => new Date(t).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

const GREETING_REAL =
  "Oi! Eu sou o analista do EspIAn, um agente de IA que consulta os dados do seu painel por ferramentas de leitura. Posso resumir um período, mostrar as páginas mais vistas, o que mais despertou interesse, as visitas em destaque e comparar duas semanas. Os números vêm do código; eu só explico. Por onde quer começar?";
const GREETING_DEMO =
  "Oi! Eu sou o analista do EspIAn. Aqui, neste exemplo, respondo com os dados fictícios, sem IA. Toque em uma das perguntas acima.";

export function EspianAsk({ agent, suggestions, demo = false }: { agent: AskAgent; suggestions: string[]; demo?: boolean }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [t0] = useState(() => Date.now());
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

  const lastUser = (() => { for (let i = turns.length - 1; i >= 0; i--) if (turns[i].role === "user") return i; return -1; })();
  const prevRole = (i: number): string | null => (i === 0 ? "model" /* a saudação */ : turns[i - 1].role);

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

      <div className="ask-phone">
        <div className="ask-contact">
          <span className="ask-avatar" aria-hidden="true">
            <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="#fff" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="2.6" fill="#fff" stroke="none" />
            </svg>
          </span>
          <b>EspIAn</b>
          <span>Analista de IA</span>
        </div>

        <div className="ask-log" aria-live="polite">
          <div className="ask-time"><b>Hoje</b> {hora(t0)}</div>

          <div className="ask-row model tail">
            <div className="ask-msg model tail">{demo ? GREETING_DEMO : GREETING_REAL}</div>
          </div>

          {turns.map((t, i) => {
            const tail = i === turns.length - 1 ? !busy : turns[i + 1].role !== t.role;
            const first = prevRole(i) !== t.role;
            const meta = [
              t.tools && t.tools.length > 0 ? `Consultou ${t.tools.map((x) => `${x.name}(${fmtArgs(x.args)})`).join(" · ")}` : t.model ? "Sem consulta aos dados" : "",
              t.model ? `${t.model}${typeof t.ms === "number" ? `, ${(t.ms / 1000).toFixed(1).replace(".", ",")} s` : ""}` : "",
              t.note ?? "",
            ].filter(Boolean).join(" — ");
            return (
              <div key={i} style={{ display: "contents" }}>
                <div className={`ask-row ${t.role}${tail ? " tail" : ""}${first ? " first" : ""}`}>
                  <div className={`ask-msg ${t.role}${tail ? " tail" : ""}${t.error ? " err" : ""}`}>{t.text}</div>
                  {meta && <div className="ask-meta">{meta}</div>}
                </div>
                {i === lastUser && <div className="ask-status">{turns[i + 1] ? "Lido" : "Entregue"}</div>}
              </div>
            );
          })}

          {busy && (
            <div className="ask-row model tail first">
              <div className="ask-msg model tail ask-typing" aria-label="Digitando"><i /><i /><i /></div>
            </div>
          )}
          <div ref={end} />
        </div>

        <form className="ask-form" onSubmit={(e) => { e.preventDefault(); send(text); }}>
          <input value={text} onChange={(e: any) => setText(e.target.value)} maxLength={600} placeholder={demo ? "Neste exemplo, use as perguntas sugeridas" : "Mensagem"} aria-label="Pergunta" />
          <button type="submit" className="ask-send" disabled={busy || !text.trim()} aria-label="Enviar">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M5 12l7-7 7 7" /></svg>
          </button>
        </form>
      </div>

      <p className="ask-cap">Você pergunta → a IA escolhe as ferramentas → o código calcula → a IA explica.</p>
    </section>
  );
}
