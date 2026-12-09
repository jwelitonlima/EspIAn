# EspIAn

Sistema próprio de telemetria e alertas para o meu portfólio. Cada visita ao site vira uma mensagem no Telegram e linhas no Supabase, com um painel privado para consultar tudo e uma demo pública com **dados fictícios**.

Ele existe porque eu queria uma automação que rodasse sem prazo de validade, na minha própria infraestrutura, e não presa a um teste gratuito de ferramenta.

> Em produção ele roda dentro do meu portfólio ([weliton-dev.vercel.app](https://weliton-dev.vercel.app)). Este repositório reúne só os arquivos do EspIAn, prontos para rodar sozinhos.

## O que ele faz

- **Tracker no navegador** (`src/lib/espian.ts`): registra páginas, cliques, rolagem e tempo; reconhece quem volta (cookie assinado + impressão digital do navegador + hash do IP).
- **Coleta** (`api/collect.ts`, Vercel Function): valida o domínio de origem, grava eventos, agrupa em sessões e aparelhos e manda os alertas.
- **Alertas no Telegram**: novo acesso, ações de interesse (ex.: abriu uma demo) e, quando a visita termina, um **relatório** com a navegação e a linha do tempo. O relatório espera alguns segundos para ter certeza de que a pessoa saiu, e edita a mesma mensagem se ela voltar.
- **Resumo diário** (`api/report.ts`, cron da Vercel às 11:00 UTC = 8h em Brasília): compara o dia anterior com o anterior a ele e destaca cidades, origens, páginas e visitas.
- **Agente de IA** (`api/agent.ts`, aba “Pergunte à IA” do painel): você pergunta em português (ex.: “quais páginas mais interessaram esta semana?”) e o **Gemini**, com *function calling*, escolhe entre cinco ferramentas fixas e **só de leitura**. Os números são calculados em código (`src/components/espian/stats.ts`); a IA apenas explica. Só contagens e nomes de cidade, origem e página chegam ao modelo, nunca IP, aparelho ou apelido. Textos vindos de visitantes são tratados como dados, não como instruções.
- **Análise no resumo diário**: o resumo ganha 2 frases escritas pelo Gemini. Se o texto trouxer qualquer número que não esteja nos dados, ele é descartado e o resumo sai sem IA.
- **Painel privado** (`/admin`): login com Supabase Auth; a segurança está no banco (RLS libera leitura só para o e-mail do admin). Abas de visitas, aparelhos, histórico e gaveta com a linha do tempo de cada visita.
- **Demo pública** (`/`): o mesmo painel com dados inventados e exemplos das mensagens do Telegram. Não faz nenhuma requisição de rede. As respostas da aba de IA são exemplos calculados com as mesmas ferramentas, sem IA.
- Aparelhos marcados como "meu aparelho" ficam silenciosos e fora das contas.

## Arquitetura

```text
navegador (tracker) ──► /api/collect ──► Supabase (events, devices, sessions)
                              │
                              └──► Telegram (novo acesso, ações, relatório da visita)

cron diário ──► /api/report ──► lê sessions/devices ──► (Gemini: 2 frases, números validados) ──► Telegram

/admin (aba IA) ──► /api/agent ──► confere o login ──► Gemini ◄──► ferramentas de leitura (stats.ts) ──► Supabase

/admin ──► Supabase Auth + REST (RLS: só o e-mail do admin lê)
```

## Stack

TypeScript, React, Vite, Tailwind CSS, Vercel Functions e cron, Supabase (PostgreSQL, Auth, RLS), Telegram Bot API e Gemini API (function calling). Não usa n8n.

## Como rodar

1. **Supabase**: no SQL Editor rode `supabase/phase1.sql`, depois `supabase/phase2.sql` (neste, troque `SEU_EMAIL_AQUI` pelo e-mail do admin e execute) e por último `supabase/phase3.sql` (limite de requisições e ajustes de segurança). Crie o usuário em Authentication e **desative novos cadastros**.
2. **Telegram**: crie um bot no @BotFather e descubra o `chat_id` da conversa com ele.
3. **Variáveis**: copie `.env.example` para `.env.local` (local) e cadastre as mesmas na Vercel. Nomes e explicação estão no arquivo; **nenhum valor vai para o Git**.
4. **Local**: `npm install` e `npm run dev` (abre em `http://localhost:3000`).
5. **Deploy**: `vercel --prod`. As variáveis `VITE_*` são lidas no build; depois de mudá-las, faça novo deploy.
6. No painel, aba **Aparelhos**, marque os seus como "meu aparelho".

## Privacidade e segurança

- O IP é guardado só como **hash** (com `ESPIAN_SALT`). Não troque o salt depois de definido, senão os aparelhos perdem o reconhecimento.
- A chave `SUPABASE_SERVICE_KEY` fica só no servidor, nunca em variável `VITE_*`.
- O servidor só aceita eventos dos domínios listados em `ALLOWED_HOSTS` (mais `localhost`).
- O agente envia ao Gemini só dados agregados. No plano gratuito da API do Gemini, o Google pode usar o conteúdo para melhorar seus produtos; confira os termos do seu plano.
- O sistema coleta dados de visita e reconhece visitantes que voltam. Quem usa em um site público deve avisar isso aos visitantes (LGPD).
- Limitações conhecidas: o painel não tem autenticação em dois fatores, e a impressão digital do navegador não foi testada em todos os navegadores.

## Estrutura

```text
api/collect.ts          recebe eventos, sessões, aparelhos e alertas
api/agent.ts           agente de IA do painel (Gemini + ferramentas de leitura)
api/report.ts           resumo diário (cron) + análise do Gemini
src/lib/espian.ts       tracker do navegador
src/pages/Admin.tsx     login + fonte de dados real (/admin)
src/components/espian/  painel (compartilhado entre /admin e a demo), aba de IA, ferramentas (stats.ts), demo e dados fictícios
supabase/phase2.sql     tabelas, RLS e função do admin
supabase/phase3.sql     limite de requisições no banco e search_path fixo
```

## Créditos

Emojis do painel: [Twemoji](https://github.com/jdecked/twemoji) (CC-BY 4.0).

## Como foi feito

O EspIAn foi desenvolvido em parceria com o **Claude** (Anthropic): a IA escreveu o código a partir do que eu pedi, e eu testei em produção e apontei cada problema até funcionar.

> `api/agent.ts` leva uma cópia do bloco de `src/components/espian/stats.ts` (as Vercel Functions não importam de `src/`). Se mudar as ferramentas, atualize os dois.

Feito por [José Weliton de Lima](https://github.com/jwelitonlima), Picos-PI.
