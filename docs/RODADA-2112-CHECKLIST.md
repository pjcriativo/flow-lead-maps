# Rodada 21/12/2026 — checklist do documento único (Partes 1–29)

Legenda: FEITO (código + teste), PARCIAL, NÃO FEITO. "Em produção" depende de deploy das Edge
(CLI do Supabase sem login válido nesta sessão) — o front sobe sozinho pelo push na main.

## Já passou e não pode quebrar
Disparo respeita janela e chip isolado · 3 mensagens seguidas = 1 resposta · IA quieta depois do
humano · "quero parar de perder clientes" não descadastra · alerta e cartão em Não qualificado ·
rodízio de chips intacto (nenhum arquivo de rodízio tocado, nenhum número excluído).

## Corrigido nesta rodada
| Item (Parte 28/29) | Estado | O que mudou |
|---|---|---|
| Alerta sem número do lead, só link interno | FEITO | `wa-ai-sdr`: removido o WhatsApp do lead; link `/dashboard?secao=whatsapp&conversa=ID` (exige login) abre a conversa |
| Alerta de "pediu proposta" sem depender do modelo | FEITO | `pedidoDeProposta()` determinístico; aviso 1x por 24 h por conversa |
| Despedida no "não tenho interesse"; não qualificado ≠ descadastro | FEITO | `recusaDeInteresse()`; resposta fixa de despedida, cartão em Não qualificado, **sem** opt-out; descadastro só para "pare/não quero mais receber" |
| Alerta de descadastro separado | FEITO | resultado `descadastrou` com texto próprio |
| Fallback que salva o atendimento | PARCIAL | repete 429/5xx (1,5 s e 4 s) antes de trocar de provedor; erro de saldo (400) continua sem retry; sem IA ⇒ vendedor assume |
| Painel do contato = Pipeline | FEITO | mesmos nomes e mapa de status do quadro (inclui Não qualificado) |
| Aviso "humano assumiu / IA pausada" | FEITO | badge relê o estado a cada 6 s, texto explicativo |
| Excluir campanha com confirmação | FEITO | diálogo interno explicando que leads e listas ficam (FK `set null`) |
| Campanha concluída quando a fila esvazia | FEITO | varredura no `wa-send-worker` |
| Percentual de resposta impossível | FEITO | respostas = contatos distintos, não mensagens |
| Caixa de envio cortando o começo | FEITO | só remove do campo o que foi enviado |
| Custo/modelo/tokens só admin interno | FEITO | `wa-conversations` filtra notas `[Custo IA]` para quem não é super admin; falha de provedor vai em nota oculta |
| Tela de chaves | PARCIAL | texto honesto (áudio já é transcrito), quem usa a config e como é o fallback; saldo só no "Testar chave" |
| Notificação interna do alerta | PARCIAL | pop-up interno (`WaAvisoResposta`) já existe; não criei tabela nova |

## NÃO FEITO (e por quê)
- Envio de mídia pelo atendente: não há endpoint de mídia da Evolution Go no código; implementar sem uma chamada real de prova seria chute.
- Dedupe do 4716 em Leads, separar conversas por campanha: exige dado de produção (sem login na CLI) e apagar/mesclar precisa de autorização. SQL de leitura pronto em `supabase/ops/auditoria_2112_leitura.sql`.
- Agenda com lembretes (1 dia, 2 h, 20 min), prospecção semanal com worker, automação visual em nós, cadastro de serviços, módulo gringa: não existem no produto; cada um é uma rodada própria. Nada foi simulado.
- Motor de automação: **continua desligado** (regra do Marcos: sem autorização de envio).
- Prova de áudio/foto reais e teste 8: só com mensagem real do 4716.

## Atualização (produção)
- Edge publicadas: wa-ai-sdr, wa-conversations, wa-campaign-control, wa-send-worker, admin-acoes.
- Migration 202612210001 (`wa_ia_falhas`) aplicada e registrada. O SDR grava as falhas do provedor e a
  tela Admin → Agente do WhatsApp mostra "sem saldo / chave inválida / sobrecarga" das últimas 48 h.
- Dado de teste: lead órfão duplicado do 4716 removido; contato de teste reautorizado (opt-out falso).
- Banco confirmou os defeitos: "não tenho interesse" tinha sido gravado como opt-out; 10 mensagens de
  1 contato; 3 campanhas "ativa" com fila vazia.
