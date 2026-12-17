import type { MouseEvent } from "react";
import { ArrowRightLeft, ChevronDown, Loader2, Trash2, UserPlus } from "lucide-react";
import { cn } from "@/lib/utils";
import { HelpTip } from "@/components/ui/help-tip";
import { LeadScoreBadge } from "@/components/leads-premium/LeadScoreBadge";
import {
  PIPELINE_STAGE_DEFINITIONS,
  stageForStatus,
  statusLabel,
  type OpportunityItem,
} from "./pipeline-premium-data";

interface PipelineListViewProps {
  opportunities: OpportunityItem[];
  selectedOpportunityId: string | null;
  selectedIds: Set<string>;
  canDelete: boolean;
  hasMoreAnyStage: boolean;
  loadingMore: boolean;
  bulkPending: boolean;
  onSelectionChange: (ids: Set<string>) => void;
  onSelectOpportunity: (opportunity: OpportunityItem) => void;
  onBulkMoveStage: () => void;
  onBulkAssign: () => void;
  onBulkDelete: () => void;
  onLoadMore: () => void;
}

const STAGE_LABEL_BY_KEY = new Map(
  PIPELINE_STAGE_DEFINITIONS.map((stage) => [stage.key, stage.title]),
);

const STAGE_BADGE_TONE: Record<string, string> = {
  novo: "border-sky-500/30 bg-sky-500/10 text-sky-300",
  contato: "border-amber-500/30 bg-amber-500/10 text-amber-300",
  qualificacao: "border-purple-500/30 bg-purple-500/10 text-purple-300",
  proposta: "border-cyan-500/30 bg-cyan-500/10 text-cyan-300",
  negociacao: "border-orange-500/30 bg-orange-500/10 text-orange-300",
  fechado: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  nao_qualificado: "border-rose-500/30 bg-rose-500/10 text-rose-300",
};

export function PipelineListView({
  opportunities,
  selectedOpportunityId,
  selectedIds,
  canDelete,
  hasMoreAnyStage,
  loadingMore,
  bulkPending,
  onSelectionChange,
  onSelectOpportunity,
  onBulkMoveStage,
  onBulkAssign,
  onBulkDelete,
  onLoadMore,
}: PipelineListViewProps) {
  const visibleIds = opportunities.map((item) => item.id);
  const allChecked = visibleIds.length > 0 && visibleIds.every((id) => selectedIds.has(id));
  const hasSelection = selectedIds.size > 0;

  const toggleAll = () => {
    const next = new Set(selectedIds);
    if (allChecked) visibleIds.forEach((id) => next.delete(id));
    else visibleIds.forEach((id) => next.add(id));
    onSelectionChange(next);
  };

  const toggleRow = (id: string, event: MouseEvent) => {
    event.stopPropagation();
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    onSelectionChange(next);
  };

  return (
    <div className="flex flex-col overflow-hidden rounded-2xl border border-home-border bg-home-surface/80">
      <div className="min-w-0 flex-1 overflow-x-auto">
        <table className="w-full border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-home-border/80 bg-home-surface-strong/60 text-[10px] font-bold uppercase tracking-wider text-home-muted/80">
              <th className="w-10 px-3 py-3 text-center">
                <input
                  type="checkbox"
                  checked={allChecked}
                  onChange={toggleAll}
                  aria-label="Selecionar todas as oportunidades visíveis"
                  className="size-3.5 rounded border-home-border bg-home-surface text-home-orange focus:ring-1 focus:ring-home-orange"
                />
              </th>
              <th className="px-3 py-3">EMPRESA / CONTATO</th>
              <th className="px-3 py-3">ETAPA / STATUS</th>
              <th className="px-3 py-3">CANAL</th>
              <th className="px-3 py-3 text-center">SCORE</th>
              <th className="px-3 py-3">VALOR</th>
              <th className="px-3 py-3">RESPONSÁVEL</th>
              <th className="px-3 py-3">ATUALIZADO</th>
            </tr>
          </thead>
          <tbody>
            {opportunities.map((item) => {
              const stageKey = stageForStatus(item.statusValue);
              const stageName = STAGE_LABEL_BY_KEY.get(stageKey) ?? stageKey;
              const isSelected = selectedOpportunityId === item.id;
              const isChecked = selectedIds.has(item.id);
              const badgeClass =
                item.statusValue === "lost" || item.statusValue === "nurture"
                  ? "border-rose-500/30 bg-rose-500/10 text-rose-300"
                  : (STAGE_BADGE_TONE[stageKey] ?? "border-home-border bg-home-surface text-white");

              return (
                <tr
                  key={item.id}
                  onClick={() => onSelectOpportunity(item)}
                  className={cn(
                    "cursor-pointer border-b border-home-border/50 transition-colors hover:bg-home-surface-strong/50",
                    isSelected && "bg-home-orange/10",
                  )}
                >
                  <td className="px-3 py-3 text-center" onClick={(e) => toggleRow(item.id, e)}>
                    <input
                      type="checkbox"
                      checked={isChecked}
                      onChange={() => undefined}
                      aria-label={`Selecionar ${item.company}`}
                      className="size-3.5 rounded border-home-border bg-home-surface text-home-orange focus:ring-1 focus:ring-home-orange"
                    />
                  </td>
                  <td className="max-w-[17rem] px-3 py-3" title={item.company}>
                    <div className="truncate font-semibold text-white">{item.company}</div>
                    <div className="truncate text-[11px] text-home-muted">
                      {item.contactName ||
                        item.whatsapp ||
                        item.phone ||
                        item.email ||
                        "Sem contato"}
                    </div>
                  </td>
                  <td className="px-3 py-3">
                    <span
                      className={cn(
                        "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[10px] font-semibold",
                        badgeClass,
                      )}
                    >
                      {stageName} · {statusLabel(item.statusValue)}
                    </span>
                  </td>
                  <td className="px-3 py-3 text-home-muted">{item.channelLabel}</td>
                  <td className="px-3 py-3 text-center">
                    <LeadScoreBadge score={item.score} size="sm" />
                  </td>
                  <td className="px-3 py-3 font-semibold text-white">{item.value || "—"}</td>
                  <td className="px-3 py-3 text-home-muted">{item.responsible}</td>
                  <td className="px-3 py-3 text-home-muted">
                    {new Date(item.updatedAt).toLocaleDateString("pt-BR")}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-home-border/70 bg-home-surface px-4 py-3 text-xs text-home-muted">
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 pr-2 text-xs font-medium text-home-foreground/90">
            <input
              type="checkbox"
              checked={allChecked}
              onChange={toggleAll}
              className="size-3.5 rounded border-home-border bg-home-surface text-home-orange"
            />
            <span>{selectedIds.size} selecionados</span>
          </label>
          <HelpTip id="pipeline_lista_massa" />

          <button
            type="button"
            disabled={!hasSelection || bulkPending}
            onClick={onBulkMoveStage}
            className="inline-flex items-center gap-1.5 rounded-lg border border-home-border bg-home-surface px-2.5 py-1 text-[11px] font-semibold text-home-foreground/90 transition-colors hover:bg-home-surface-strong hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowRightLeft className="size-3 text-home-orange" />
            <span>Mover etapa</span>
          </button>

          <button
            type="button"
            disabled={!hasSelection || bulkPending}
            onClick={onBulkAssign}
            className="inline-flex items-center gap-1.5 rounded-lg border border-home-border bg-home-surface px-2.5 py-1 text-[11px] font-semibold text-home-foreground/90 transition-colors hover:bg-home-surface-strong hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            <UserPlus className="size-3 text-cyan-400" />
            <span>Trocar responsável</span>
          </button>

          <button
            type="button"
            disabled={!hasSelection || !canDelete || bulkPending}
            onClick={onBulkDelete}
            title={
              !canDelete ? "Apenas administradores ou gerentes podem excluir leads" : undefined
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-300 transition-colors hover:bg-red-500/20 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Trash2 className="size-3" />
            <span>Excluir</span>
          </button>

          {hasSelection ? (
            <button
              type="button"
              onClick={() => onSelectionChange(new Set())}
              className="text-[11px] text-home-muted underline hover:text-white"
            >
              Limpar seleção
            </button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <span className="text-[11px]">{opportunities.length} carregado(s)</span>
          {hasMoreAnyStage ? (
            <button
              type="button"
              disabled={loadingMore}
              onClick={onLoadMore}
              className="inline-flex items-center gap-1.5 rounded-lg border border-home-border bg-home-surface-strong px-2.5 py-1 text-[11px] font-semibold text-white hover:border-home-orange/50 disabled:opacity-50"
            >
              {loadingMore ? (
                <Loader2 className="size-3 animate-spin" />
              ) : (
                <ChevronDown className="size-3" />
              )}
              <span>Carregar mais</span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}
