import type { UsuarioPlataforma } from "@/services/admin";

export type ElegibilidadeExclusao = {
  elegivel: boolean;
  motivoBloqueio: string | null;
  temDadosHistoricos: boolean;
};

export type ResultadoItemExclusao = {
  user_id?: string;
  email?: string;
  status?: "deleted" | "blocked" | "failed";
  reason?: string;
  detail?: string;
  records?: number;
  chips?: number;
};

export type RespostaExclusaoApi = {
  ok?: boolean;
  reason?: string;
  detalhe?: string;
  deleted?: number;
  blocked?: number;
  failed?: number;
  results?: ResultadoItemExclusao[];
};

const MOTIVOS_EXCLUSAO: Record<string, string> = {
  propria_conta: "Não é permitido excluir a própria conta administrativa.",
  conta_protegida: "Conta protegida (Super Admin).",
  conta_com_acesso: "A conta está com acesso liberado. Bloqueie o acesso antes de excluir.",
  organizacao_com_outros_membros:
    "Usuário é proprietário de uma organização com outros membros ativos. Transfira a propriedade antes.",
  ultimo_admin_organizacao:
    "Usuário é o último administrador de uma organização. Promova outro administrador antes.",
  chip_whatsapp_ativo:
    "Há um chip WhatsApp conectado ou aguardando pareamento. Desconecte e remova o chip antes.",
  conta_com_dados:
    "Conta possui histórico operacional (leads, campanhas, buscas ou consumo). Marque a opção de remoção definitiva de dados para prosseguir.",
  usuario_nao_encontrado: "Usuário não encontrado no sistema.",
  confirmacao_invalida: "A confirmação digitada não confere.",
  usuarios_invalidos: "Nenhum usuário válido foi informado para exclusão.",
  falha_deletar: "Falha no banco de dados ou Supabase Auth ao excluir a conta.",
};

export function traduzirMotivoExclusao(reason?: string, detail?: string): string {
  const base = (reason && MOTIVOS_EXCLUSAO[reason]) || reason || "Não foi possível excluir a conta.";
  return detail ? `${base} (${detail})` : base;
}

export function avaliarElegibilidadeExclusao(
  user: UsuarioPlataforma,
  currentActorId?: string | null,
): ElegibilidadeExclusao {
  const temDadosHistoricos =
    user.operacao.consumo_mes.leads > 0 ||
    user.operacao.consumo_mes.sites > 0 ||
    user.operacao.consumo_mes.campanhas > 0 ||
    user.operacao.requisicoes_mes > 0 ||
    user.operacao.custo_mes_usd > 0 ||
    user.operacao.whatsapp.total > 0;

  if (currentActorId && user.id === currentActorId) {
    return {
      elegivel: false,
      motivoBloqueio: MOTIVOS_EXCLUSAO.propria_conta,
      temDadosHistoricos,
    };
  }
  if (user.is_super_admin) {
    return {
      elegivel: false,
      motivoBloqueio: MOTIVOS_EXCLUSAO.conta_protegida,
      temDadosHistoricos,
    };
  }
  if (user.acesso_liberado) {
    return {
      elegivel: false,
      motivoBloqueio: MOTIVOS_EXCLUSAO.conta_com_acesso,
      temDadosHistoricos,
    };
  }
  if (user.operacao.whatsapp.conectados > 0) {
    return {
      elegivel: false,
      motivoBloqueio: MOTIVOS_EXCLUSAO.chip_whatsapp_ativo,
      temDadosHistoricos,
    };
  }

  return {
    elegivel: true,
    motivoBloqueio: null,
    temDadosHistoricos,
  };
}

export function particionarLoteExclusao(
  users: UsuarioPlataforma[],
  currentActorId?: string | null,
) {
  const elegiveis: UsuarioPlataforma[] = [];
  const protegidas: Array<{ user: UsuarioPlataforma; motivo: string }> = [];

  for (const user of users) {
    const check = avaliarElegibilidadeExclusao(user, currentActorId);
    if (check.elegivel) {
      elegiveis.push(user);
    } else {
      protegidas.push({
        user,
        motivo: check.motivoBloqueio ?? "Conta protegida",
      });
    }
  }

  return {
    total: users.length,
    elegiveis,
    protegidas,
  };
}

export function resumirRespostaExclusao(result: RespostaExclusaoApi): {
  deleted: number;
  blocked: number;
  failed: number;
  deletedIds: string[];
  mensagensSucesso: string[];
  mensagensAviso: string[];
  mensagensErro: string[];
} {
  const results = Array.isArray(result.results) ? result.results : [];
  const deleted = Number(result.deleted ?? (result.ok && results.length === 0 ? 1 : 0));
  const blocked = Number(result.blocked ?? 0);
  const failed = Number(result.failed ?? (result.ok === false && blocked === 0 ? 1 : 0));

  const deletedIds = results
    .filter((r) => r.status === "deleted" && typeof r.user_id === "string")
    .map((r) => r.user_id as string);

  const mensagensSucesso: string[] = [];
  const mensagensAviso: string[] = [];
  const mensagensErro: string[] = [];

  if (deleted > 0) {
    mensagensSucesso.push(
      `${deleted} conta${deleted === 1 ? "" : "s"} excluída${deleted === 1 ? "" : "s"} com sucesso.`,
    );
  }

  for (const item of results) {
    const prefix = item.email ? `${item.email}: ` : "";
    if (item.status === "blocked") {
      mensagensAviso.push(`${prefix}${traduzirMotivoExclusao(item.reason, item.detail)}`);
    } else if (item.status === "failed") {
      mensagensErro.push(`${prefix}${traduzirMotivoExclusao(item.reason, item.detail)}`);
    }
  }

  if (blocked > 0 && mensagensAviso.length === 0) {
    mensagensAviso.push(
      `${blocked} conta${blocked === 1 ? " foi bloqueada" : "s foram bloqueadas"} pelas regras de proteção.`,
    );
  }

  if (result.ok === false && mensagensErro.length === 0 && mensagensAviso.length === 0) {
    mensagensErro.push(traduzirMotivoExclusao(result.reason, result.detalhe));
  }

  return {
    deleted,
    blocked,
    failed,
    deletedIds,
    mensagensSucesso,
    mensagensAviso,
    mensagensErro,
  };
}
