# Rodada final 21/12/2026 — o que mudou e roteiro da Camila

## 1. Proposta por campanha (correção do reteste)
- Causa: a mesma conversa recebe campanhas diferentes e a janela de 24 h olhava só a conversa; o aceite
  da campanha anterior valia para a nova. Agora a nota de aceite leva a marca `[camp:<id>]` e a consulta
  filtra pela campanha da conversa.
- Primeiro pedido da campanha: confirma ao cliente, alerta o vendedor (sem número do lead, com link
  interno) e vai para Negociação. Repetição na mesma conversa/campanha: só nota interna.
- Contato de teste 4716: lead reautorizado (opt-out removido, status "contatado"), IA ligada e retomada
  (turnos zerados), nota de registro na conversa.

## 2. Transferência silenciosa e devolução
- Pergunta de preço (regra fixa) ou pergunta específica que o modelo marca como `transferir_humano`:
  a IA NÃO escreve ao cliente, pausa a conversa, grava nota `[Atendimento]` e avisa o vendedor
  ("assuma a conversa", sem número, com link). Pedido de proposta/reunião continua sendo confirmado.
- O vendedor atende pelo sistema, no mesmo chip da conversa (histórico e Pipeline intactos).
- Selo na conversa: "Atendendo: IA" ou "Atendendo: humano". Botão "Devolver para a IA" (função
  `wa_devolver_para_ia`): zera turnos, registra nota com o nome de quem devolveu e a IA retoma com o
  histórico, instruída a não repetir o que já foi respondido. Contato descadastrado não volta para a IA.
- A devolução NÃO dispara resposta sozinha: a IA responde na próxima mensagem do cliente.

## 3. Agenda interna (sem Google Calendar)
- Tabelas `agenda_disponibilidade`, `agenda_compromissos` (conflito impedido no banco), `agenda_lembretes`.
- Tela nova: Gestão Comercial → Agenda (semana, filtro por vendedor, nova reunião, remarcar, cancelar,
  disponibilidade semanal, lembretes e histórico). A antiga "Agenda Inteligente" demonstrativa do módulo
  de agentes agora abre essa mesma tela real.
- SDR: ao falar de reunião, lê os horários livres reais do vendedor, oferece até 3, grava com checagem
  de conflito, confirma só o que foi gravado, move o cartão para Negociação e alerta o vendedor.
  Cancelamento e remarcação pelo cliente funcionam pela conversa.
- Lembretes: 1 dia antes, 2 h antes (confirmando), 10 min antes (cliente) e 10 min antes ao vendedor
  (abrir o Meet e mandar o convite pela conversa). Uma linha por tipo: remarcar reprograma sem duplicar;
  cancelar e descadastro interrompem os lembretes ao cliente e registram na conversa e no compromisso.
- NÃO ligado: o cron que envia os lembretes (`supabase/ops/agenda_lembretes_cron.sql`). Enquanto o Marcos
  não autorizar o envio a gente real, os lembretes ficam "pendente" no banco e nada sai.

## Roteiro curto da Camila (fechamento)
1. Campanha nova para o 4716: responder "quero uma proposta" → confirmação + alerta ao vendedor +
   cartão em Negociação. Repetir na mesma conversa → só nota, sem resposta e sem 2º alerta.
2. Perguntar "quanto custa?" → cliente não recebe nada; vendedor recebe o alerta; selo vira "humano".
   Responder pelo sistema; clicar "Devolver para a IA"; nova mensagem do cliente → IA segue sem repetir.
3. Agenda: configurar disponibilidade; pedir "quero marcar uma reunião" → horários livres reais; escolher
   um → confirmação, cartão em Negociação, alerta; conferir os 4 lembretes "pendente" no compromisso;
   remarcar e cancelar (pelo cliente e pela tela); descadastro → lembretes do cliente cancelados.
4. Passada final: disparo respeitando janela/rodízio, "não tenho interesse" sem descadastro,
   descadastro duas vezes, mídia, exclusão de campanha, falhas do provedor, reativação.
