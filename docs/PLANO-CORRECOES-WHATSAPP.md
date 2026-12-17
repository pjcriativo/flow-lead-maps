# Plano de correções — WhatsApp, SDR e Automação

Base: documento de testes de 15 e 16/12/2026. Atualizado em 17/12/2026.
Regras: o rodízio não muda e nenhum número é excluído.

## Já resolvido

| Item | Situação |
|---|---|
| QR Code não gerava | Imagem da Evolution GO atualizada |
| 4998 e 4716 visíveis e conectados | Conectados |
| Envio de teste para um destinatário, com remetente escolhido | Publicado |
| Conversa duplicada por identificador `@lid` | Corrigido |
| SDR mudo (erro 500 ao enviar) e worker com a mesma falha | Corrigido |
| Alerta ao vendedor (4716, saindo pelo 4998) | Funciona na primeira resposta |
| Mensagem pronta de gastronomia, lista pré-selecionada, total da lista anterior | Corrigido |
| Acentos quebrados e números inventados no cartão de desempenho | Corrigido (gráfico rotulado como ilustrativo) |
| Timeout na tela e aviso quando a Evolution cai | Publicado |
| Tela própria de IA do agente do WhatsApp (chave, modelo, teste) | Publicado |
| Mesma pessoa com e sem o 9 numa conversa só (novas mensagens) | Publicado |

## Bloqueado, aguardando o dono

| Item | O que falta |
|---|---|
| Resposta escrita por IA | Crédito na Anthropic ou na OpenAI |
| Testar a chave do agente na tela nova | Crédito na conta do provedor |
| Transcrição de áudio e leitura de imagem | Chave com crédito |
| Motor de automações (`automation_execution_enabled`) | Autorização: a chave vale para todas as organizações |
| Prospecção por Google Maps com provedor pago | Autorização de gasto para a ação |

## Disparo de campanha (17/12/2026, Parte 7 do documento de testes)

- Causa do erro "non-2xx": `wa_prepare_campaign` usa `digest()` sem enxergar o schema `extensions`.
  Nenhuma fila foi preparada até hoje (`wa_envios` vazio).
- No código: mensagem real na tela, rascunho cancelado quando a fila falha, nenhuma lista
  pré-selecionada, busca no Maps separada do disparo, total de contatos no botão.
- Aguardando autorização: aplicar `202612170001_wa_prepare_campaign_digest.sql` e publicar
  `wa-campaign-control`. O cron `wa-send-worker` está ativo: depois disso, campanha liberada envia.
- Ainda aberto: "não" do contato avisar o vendedor; cartão no Pipeline só depois da resposta.

## A fazer, em ordem

### Lote 1 — confiabilidade do teste
1. Identidade com e sem o 9: conversas feito; falta o lead no Pipeline e juntar duplicadas antigas.
2. Envio de teste idempotente (um clique, uma mensagem).
3. Alerta ao vendedor em toda resposta relevante, com link e registro no histórico.
4. Alerta de teste com registro de entrega (Vendedores e Alertas).
5. Pipeline: um contato, um cartão; resposta move de Novo Lead para a etapa definida.

### Lote 2 — campanha
6. Escolha entre Disparo e Captação na prospecção.
7. Remetente previsto pelo rodízio na revisão e nos detalhes.
8. Motivo do bloqueio, quem libera e próximo passo; fila visível com aprovar, disparar e cancelar.
9. Lista com contato manual, deduplicação e busca de lead por telefone.
10. Menu de ações sem corte; retorno visível em "Preparar fila".
11. Trocar `confirm`/`prompt` do navegador por modais do app.
12. Estado de carregamento antes de dizer "nenhum número".

### Lote 3 — agentes
13. Aba Scripts vira Agentes, com os seis agentes prontos e prévia em conversa. Feito no código em 17/12/2026. Falta: agente responder conversas recebidas (Boas-vindas, Agendamento, Atendimento), cadência do Follow-up e conferência da tela logado.
14. Criação em cinco passos com teste antes de ativar.
15. Seletor "Quem responde por você" na campanha e na automação.
16. Automação como linha do tempo, com os quatro modelos.
17. Estado único e honesto: nada de "ativo" com motor bloqueado.

### Lote 4 — limpeza
18. Métricas demonstrativas em Painel, Relatórios e Campanhas (datas de 2024, IDs internos).
19. Catálogo de modelos do admin atualizado.

## Achado em 17/12/2026
O envio não troca `{{cidade}}` nem `{{segmento}}` (só nome, empresa, cargo e telefone). Os botões e a
mensagem padrão foram ajustados; campanhas já criadas com essas variáveis precisam ser revisadas.

## Critério de aceite
Teste real no celular, do início ao fim: captação, disparo pelo rodízio, resposta em texto e
áudio, alerta, cartão no Pipeline, follow-up que para quando a pessoa recusa.
