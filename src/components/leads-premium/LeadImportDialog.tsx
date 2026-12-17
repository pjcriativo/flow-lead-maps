import { useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { foiColetado } from "@/lib/wa-consentimento";
import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderInput,
  Loader2,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { HelpTip } from "@/components/ui/help-tip";
import { supabase } from "@/integrations/supabase/client";
import { getLeadWorkspaceContext } from "@/lib/leads-api";
import {
  autoMapLeadColumns,
  buildLeadImportRows,
  buildLeadImportTemplateCsv,
  importLeadsBatch,
  parseLeadsCsv,
  type LeadColumnMapping,
  type LeadImportField,
} from "@/lib/leads-import";

const FIELD_OPTIONS: Array<{ value: LeadImportField | "ignore"; label: string }> = [
  { value: "ignore", label: "Ignorar coluna" },
  { value: "business_name", label: "Empresa / Nome *" },
  { value: "owner_name", label: "Contato / Responsável" },
  { value: "phone", label: "Telefone" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "email", label: "E-mail" },
  { value: "website", label: "Website" },
  { value: "category", label: "Categoria / Nicho" },
  { value: "city", label: "Cidade" },
  { value: "state", label: "UF / Estado" },
  { value: "address", label: "Endereço" },
  { value: "notes", label: "Notas" },
];

interface LeadImportDialogProps {
  open: boolean;
  lists: Array<{ id: string; name: string }>;
  onOpenChange: (open: boolean) => void;
  onImported: () => Promise<void> | void;
  onPullInternalList?: (listId: string) => void;
}

export function LeadImportDialog({
  open,
  lists,
  onOpenChange,
  onImported,
  onPullInternalList,
}: LeadImportDialogProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mode, setMode] = useState<"csv" | "internal">("csv");
  const [rawText, setRawText] = useState("");
  const [fileName, setFileName] = useState<string | null>(null);
  const [mapping, setMapping] = useState<LeadColumnMapping>({});
  const [listMode, setListMode] = useState<"none" | "existing" | "new">("none");
  const [selectedListId, setSelectedListId] = useState("");
  const [newListName, setNewListName] = useState("");
  const [whatsappOptIn, setWhatsappOptIn] = useState(false);
  const [importing, setImporting] = useState(false);

  // Estado da aba "Puxar Lista Interna"
  const [sourceListId, setSourceListId] = useState("");
  const [loadingSourceList, setLoadingSourceList] = useState(false);
  const [sourceStats, setSourceStats] = useState<{
    total: number;
    withPhone: number;
    missingOptInIds: string[];
  }>({ total: 0, withPhone: 0, missingOptInIds: [] });

  useEffect(() => {
    if (!open) return;
    setMode("csv");
    setRawText("");
    setFileName(null);
    setMapping({});
    setListMode("none");
    setSelectedListId("");
    setNewListName("");
    setWhatsappOptIn(false);
    setImporting(false);
    setSourceListId("");
    setSourceStats({ total: 0, withPhone: 0, missingOptInIds: [] });
  }, [open]);

  useEffect(() => {
    if (!open || mode !== "internal" || !sourceListId) {
      setSourceStats({ total: 0, withPhone: 0, missingOptInIds: [] });
      return;
    }
    let cancelled = false;
    setLoadingSourceList(true);
    supabase
      .from("leads")
      .select("id, whatsapp, phone, whatsapp_opt_in, whatsapp_opt_out, place_id")
      .eq("list_id", sourceListId)
      .then(({ data, error }) => {
        if (cancelled) return;
        if (error) {
          toast.error("Não foi possível consultar os leads desta lista.");
          setSourceStats({ total: 0, withPhone: 0, missingOptInIds: [] });
          return;
        }
        const rows = data ?? [];
        const withPhone = rows.filter((l) => Boolean(l.whatsapp || l.phone)).length;
        const missingOptInIds = rows
          .filter(
            (l) =>
              Boolean(l.whatsapp || l.phone) &&
              !l.whatsapp_opt_out &&
              !l.whatsapp_opt_in &&
              !foiColetado(l),
          )
          .map((l) => l.id);
        setSourceStats({
          total: rows.length,
          withPhone,
          missingOptInIds,
        });
      })
      .finally(() => {
        if (!cancelled) setLoadingSourceList(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, mode, sourceListId]);

  const parsed = useMemo(() => parseLeadsCsv(rawText), [rawText]);

  useEffect(() => {
    if (parsed.headers.length > 0) {
      setMapping(autoMapLeadColumns(parsed.headers));
    } else {
      setMapping({});
    }
  }, [parsed.headers]);

  const hasBusinessNameMapping = useMemo(
    () => Object.values(mapping).includes("business_name"),
    [mapping],
  );

  const previewResult = useMemo(() => {
    if (!parsed.rows.length || !hasBusinessNameMapping) {
      return { valid: [], skipped: parsed.rows.length };
    }
    return buildLeadImportRows(parsed.rows, mapping);
  }, [parsed.rows, mapping, hasBusinessNameMapping]);

  const handleFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setFileName(file.name);
      setRawText(text);
    } catch {
      toast.error("Não foi possível ler o arquivo selecionado.");
    } finally {
      event.target.value = "";
    }
  };

  const downloadTemplate = () => {
    const csv = buildLeadImportTemplateCsv();
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "modelo-importacao-leads.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const handleImportCsv = async () => {
    if (!hasBusinessNameMapping) {
      toast.error("Mapeie pelo menos a coluna 'Empresa / Nome *'.");
      return;
    }
    if (!previewResult.valid.length) {
      toast.error("Nenhum lead válido encontrado na planilha.");
      return;
    }
    if (listMode === "existing" && !selectedListId) {
      toast.error("Selecione a lista de destino.");
      return;
    }
    if (listMode === "new" && !newListName.trim()) {
      toast.error("Informe o nome da nova lista.");
      return;
    }

    setImporting(true);
    try {
      const result = await importLeadsBatch({
        rows: previewResult.valid,
        listId: listMode === "existing" ? selectedListId : null,
        newListName: listMode === "new" ? newListName : null,
        whatsappOptIn,
      });

      const skippedTotal = previewResult.skipped + result.skipped;
      toast.success(
        `${result.imported} lead(s) importado(s) com sucesso${
          skippedTotal > 0 ? ` (${skippedTotal} linha(s) ignorada(s))` : ""
        }.`,
      );
      await onImported();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao importar leads.");
    } finally {
      setImporting(false);
    }
  };

  const handlePullInternal = async () => {
    if (!sourceListId || sourceStats.total === 0) return;
    setImporting(true);
    try {
      if (whatsappOptIn && sourceStats.missingOptInIds.length > 0) {
        const context = await getLeadWorkspaceContext();
        const { error } = await supabase
          .from("leads")
          .update({
            whatsapp_opt_in: true,
            whatsapp_opt_in_at: new Date().toISOString(),
            whatsapp_consent_source: "lista_interna_central",
            whatsapp_consent_purpose: "prospeccao_comercial",
            updated_at: new Date().toISOString(),
          })
          .in("id", sourceStats.missingOptInIds)
          .eq("org_id", context.orgId);
        if (error) throw error;
      }

      onPullInternalList?.(sourceListId);
      const listName = lists.find((l) => l.id === sourceListId)?.name ?? "lista selecionada";
      toast.success(
        `${sourceStats.total} lead(s) carregado(s) da lista "${listName}"${
          whatsappOptIn && sourceStats.missingOptInIds.length > 0
            ? ` (${sourceStats.missingOptInIds.length} opt-in confirmado(s))`
            : ""
        }.`,
      );
      await onImported();
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Falha ao puxar lista interna.");
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !importing && onOpenChange(next)}>
      <DialogContent className="max-h-[92vh] overflow-y-auto border-home-border bg-home-background text-white sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base font-bold">
            <FileSpreadsheet className="size-4 text-home-orange" />
            <span>Importar ou puxar lista de leads</span>
            <HelpTip id="leads_importar" />
          </DialogTitle>
        </DialogHeader>

        {/* Seletor de Modo: Planilha CSV vs Puxar Lista Interna */}
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-home-border bg-home-surface/60 p-1 text-xs">
          <button
            type="button"
            onClick={() => setMode("csv")}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 font-semibold transition-all ${
              mode === "csv"
                ? "bg-home-orange text-white shadow-sm"
                : "text-home-muted hover:text-white"
            }`}
          >
            <FileSpreadsheet className="size-3.5" />
            <span>Planilha CSV / TXT</span>
          </button>
          <button
            type="button"
            onClick={() => setMode("internal")}
            className={`flex items-center justify-center gap-2 rounded-lg px-3 py-2 font-semibold transition-all ${
              mode === "internal"
                ? "bg-home-orange text-white shadow-sm"
                : "text-home-muted hover:text-white"
            }`}
          >
            <FolderInput className="size-3.5" />
            <span>Puxar Lista Interna</span>
          </button>
        </div>

        {mode === "csv" ? (
          <div className="space-y-4 text-xs">
            {/* Upload + Modelo */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-dashed border-home-border bg-home-surface/60 p-4">
              <div className="space-y-1">
                <p className="font-semibold text-white">
                  {fileName ? `Arquivo: ${fileName}` : "Selecione um arquivo .csv ou .txt"}
                </p>
                <p className="text-[11px] text-home-muted">
                  Aceita separador por vírgula (,), ponto e vírgula (;) ou tabulação.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={downloadTemplate}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-home-border bg-home-surface px-3 text-[11px] font-semibold text-white hover:bg-home-surface-strong"
                >
                  <Download className="size-3.5 text-home-muted" />
                  Baixar modelo CSV
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-home-orange px-3.5 text-[11px] font-bold text-white hover:bg-home-orange/90"
                >
                  <Upload className="size-3.5" />
                  Escolher arquivo
                </button>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.txt,text/csv,text/plain"
                  onChange={(event) => void handleFileChange(event)}
                  className="hidden"
                />
              </div>
            </div>

            {/* Colar CSV manualmente */}
            <div className="space-y-1.5">
              <label className="text-[11px] font-semibold text-home-muted">
                Ou cole os dados CSV abaixo (1ª linha = cabeçalho, ex: Empresa;WhatsApp;Cidade)
              </label>
              <textarea
                rows={4}
                value={rawText}
                onChange={(event) => setRawText(event.target.value)}
                placeholder={
                  "Empresa;Contato;WhatsApp;E-mail;Cidade;UF\nClínica Sorriso;João;5511999998888;joao@clinica.com;São Paulo;SP"
                }
                className="w-full rounded-xl border border-home-border bg-home-surface p-3 font-mono text-[11px] text-white outline-none placeholder:text-home-muted/60 focus:border-home-orange"
              />
            </div>

            {/* Mapeamento de colunas */}
            {parsed.headers.length > 0 ? (
              <div className="space-y-2.5 rounded-xl border border-home-border bg-home-surface/40 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-white">
                    Mapeamento de colunas ({parsed.rows.length} linha(s) detectada(s))
                  </span>
                  <span className="text-[11px] text-emerald-400">
                    {previewResult.valid.length} válido(s)
                    {previewResult.skipped > 0 ? ` · ${previewResult.skipped} sem empresa` : ""}
                  </span>
                </div>

                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {parsed.headers.map((header, index) => (
                    <div
                      key={`${header}-${index}`}
                      className="space-y-1 rounded-lg border border-home-border/70 bg-home-background/70 p-2"
                    >
                      <div
                        className="truncate text-[10px] font-semibold text-home-muted"
                        title={header}
                      >
                        Coluna: <span className="text-white">{header || `#${index + 1}`}</span>
                      </div>
                      <select
                        value={mapping[index] ?? "ignore"}
                        onChange={(event) =>
                          setMapping((prev) => ({
                            ...prev,
                            [index]: event.target.value as LeadImportField | "ignore",
                          }))
                        }
                        className="h-8 w-full rounded-lg border border-home-border bg-home-surface px-2 text-[11px] text-white outline-none focus:border-home-orange"
                      >
                        {FIELD_OPTIONS.map((option) => (
                          <option key={option.value} value={option.value}>
                            {option.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  ))}
                </div>

                {!hasBusinessNameMapping ? (
                  <p className="text-[11px] font-semibold text-amber-400">
                    Selecione qual coluna representa "Empresa / Nome *" para habilitar a importação.
                  </p>
                ) : null}
              </div>
            ) : null}

            {/* Lista de destino + Consentimento WhatsApp */}
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 rounded-xl border border-home-border bg-home-surface/40 p-3.5">
                <label className="text-[11px] font-bold text-white">Lista de destino</label>
                <select
                  value={listMode}
                  onChange={(event) =>
                    setListMode(event.target.value as "none" | "existing" | "new")
                  }
                  className="h-9 w-full rounded-xl border border-home-border bg-home-surface px-3 text-xs text-white outline-none focus:border-home-orange"
                >
                  <option value="none">Sem lista (somente Central de Leads)</option>
                  <option value="existing">Adicionar a uma lista existente</option>
                  <option value="new">Criar nova lista agora</option>
                </select>

                {listMode === "existing" ? (
                  <select
                    value={selectedListId}
                    onChange={(event) => setSelectedListId(event.target.value)}
                    className="mt-2 h-9 w-full rounded-xl border border-home-border bg-home-surface px-3 text-xs text-white outline-none focus:border-home-orange"
                  >
                    <option value="">Selecione a lista...</option>
                    {lists.map((list) => (
                      <option key={list.id} value={list.id}>
                        {list.name}
                      </option>
                    ))}
                  </select>
                ) : null}

                {listMode === "new" ? (
                  <input
                    type="text"
                    value={newListName}
                    onChange={(event) => setNewListName(event.target.value)}
                    placeholder="Nome da nova lista..."
                    className="mt-2 h-9 w-full rounded-xl border border-home-border bg-home-surface px-3 text-xs text-white outline-none focus:border-home-orange"
                  />
                ) : null}
              </div>

              <div className="space-y-2 rounded-xl border border-home-border bg-home-surface/40 p-3.5">
                <label className="flex cursor-pointer items-start gap-2.5">
                  <input
                    type="checkbox"
                    checked={whatsappOptIn}
                    onChange={(event) => setWhatsappOptIn(event.target.checked)}
                    className="mt-0.5 size-4 rounded border-home-border bg-home-surface text-home-orange"
                  />
                  <span className="space-y-1">
                    <span className="block font-bold text-white">
                      Confirmar consentimento (opt-in) WhatsApp
                    </span>
                    <span className="block text-[11px] leading-relaxed text-home-muted">
                      Marca os leads com telefone/WhatsApp como elegíveis para disparos e campanhas
                      com rodízio de chips.
                    </span>
                  </span>
                </label>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-4 text-xs">
            <div className="space-y-2 rounded-xl border border-home-border bg-home-surface/40 p-4">
              <label className="block text-[11px] font-bold text-white">
                Selecione uma lista interna para puxar na Central de Leads
              </label>
              <select
                value={sourceListId}
                onChange={(event) => setSourceListId(event.target.value)}
                className="h-10 w-full rounded-xl border border-home-border bg-home-surface px-3 text-xs text-white outline-none focus:border-home-orange"
              >
                <option value="">Escolha uma lista interna...</option>
                {lists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))}
              </select>

              {sourceListId ? (
                loadingSourceList ? (
                  <p className="inline-flex items-center gap-2 pt-2 text-[11px] text-home-muted">
                    <Loader2 className="size-3.5 animate-spin" /> Verificando leads da lista...
                  </p>
                ) : (
                  <div className="mt-2 grid grid-cols-3 gap-2 rounded-xl border border-home-border bg-home-background/70 p-3 text-center">
                    <div>
                      <div className="text-base font-bold text-white">{sourceStats.total}</div>
                      <div className="text-[10px] text-home-muted">Leads na lista</div>
                    </div>
                    <div>
                      <div className="text-base font-bold text-emerald-400">
                        {sourceStats.withPhone}
                      </div>
                      <div className="text-[10px] text-home-muted">Com telefone/WhatsApp</div>
                    </div>
                    <div>
                      <div className="text-base font-bold text-amber-400">
                        {sourceStats.missingOptInIds.length}
                      </div>
                      <div className="text-[10px] text-home-muted">Sem opt-in ainda</div>
                    </div>
                  </div>
                )
              ) : null}
            </div>

            <div className="space-y-2 rounded-xl border border-home-border bg-home-surface/40 p-3.5">
              <label className="flex cursor-pointer items-start gap-2.5">
                <input
                  type="checkbox"
                  checked={whatsappOptIn}
                  onChange={(event) => setWhatsappOptIn(event.target.checked)}
                  className="mt-0.5 size-4 rounded border-home-border bg-home-surface text-home-orange"
                />
                <span className="space-y-1">
                  <span className="block font-bold text-white">
                    Confirmar opt-in WhatsApp dos leads desta lista
                  </span>
                  <span className="block text-[11px] leading-relaxed text-home-muted">
                    Garante que todos os leads com telefone desta lista fiquem liberados para
                    campanhas e disparo em lote com rodízio de chips.
                  </span>
                </span>
              </label>
            </div>
          </div>
        )}

        <DialogFooter className="gap-2 pt-2">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            disabled={importing}
            className="h-9 rounded-xl border border-home-border px-4 text-xs font-semibold text-home-muted hover:text-white disabled:opacity-40"
          >
            Cancelar
          </button>

          {mode === "csv" ? (
            <button
              type="button"
              onClick={() => void handleImportCsv()}
              disabled={importing || previewResult.valid.length === 0 || !hasBusinessNameMapping}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-home-orange px-4 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {importing ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="size-3.5" />
              )}
              {importing ? "Importando..." : `Importar ${previewResult.valid.length} lead(s)`}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => void handlePullInternal()}
              disabled={importing || loadingSourceList || !sourceListId || sourceStats.total === 0}
              className="inline-flex h-9 items-center gap-2 rounded-xl bg-home-orange px-4 text-xs font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {importing ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <CheckCircle2 className="size-3.5" />
              )}
              {importing ? "Puxando..." : `Puxar ${sourceStats.total} lead(s)`}
            </button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
