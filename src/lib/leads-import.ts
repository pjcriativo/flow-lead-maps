import { supabase } from "@/integrations/supabase/client";
import { getLeadWorkspaceContext, type Lead } from "@/lib/leads-api";
import { type LeadImportRowInput } from "@/lib/leads-import-parser";

export * from "@/lib/leads-import-parser";

export type ImportLeadsResult = {
  imported: number;
  skipped: number;
  listId: string | null;
  leads: Lead[];
};

/**
 * Importa leads em lote respeitando multi-tenant (org_id, user_id, assigned_to) e RLS.
 * Quando `whatsappOptIn` for true, registra consentimento explícito para disparo WhatsApp.
 */
export async function importLeadsBatch(params: {
  rows: LeadImportRowInput[];
  listId?: string | null;
  newListName?: string | null;
  whatsappOptIn: boolean;
  consentSource?: string;
  consentPurpose?: string;
}): Promise<ImportLeadsResult> {
  if (!params.rows.length) {
    throw new Error("Nenhum lead válido encontrado para importar.");
  }

  const context = await getLeadWorkspaceContext();
  let targetListId = params.listId || null;

  if (!targetListId && params.newListName?.trim()) {
    const firstCity = params.rows.find((r) => r.city)?.city ?? "";
    const firstNiche = params.rows.find((r) => r.category)?.category ?? "";
    const { data: createdList, error: listError } = await supabase
      .from("lead_lists")
      .insert({
        name: params.newListName.trim(),
        city: firstCity,
        niche: firstNiche,
        user_id: context.userId,
        org_id: context.orgId,
      })
      .select("id")
      .single();
    if (listError) throw listError;
    targetListId = createdList.id;
  }

  const now = new Date().toISOString();
  const payload = params.rows.map((row) => {
    const phone = row.phone || null;
    const whatsapp = row.whatsapp || row.phone || null;
    const email = row.email || null;
    const website = row.website || null;
    const hasPhone = Boolean(phone || whatsapp);

    return {
      user_id: context.userId,
      org_id: context.orgId,
      assigned_to: context.userId,
      business_name: row.business_name,
      owner_name: row.owner_name ?? null,
      phone,
      whatsapp,
      email,
      website,
      category: row.category ?? null,
      city: row.city ?? null,
      state: row.state ?? null,
      address: row.address ?? null,
      notes: row.notes ?? null,
      list_id: targetListId,
      status: "new",
      score: 0,
      origem_fonte: "manual",
      sem_contato: !hasPhone && !email,
      has_phone: hasPhone,
      has_website: Boolean(website),
      ...(params.whatsappOptIn && hasPhone
        ? {
            whatsapp_opt_in: true,
            whatsapp_opt_in_at: now,
            whatsapp_consent_source: params.consentSource?.trim() || "importacao_csv",
            whatsapp_consent_purpose: params.consentPurpose?.trim() || "prospeccao_comercial",
          }
        : {}),
    };
  });

  const insertedLeads: Lead[] = [];
  const CHUNK_SIZE = 100;
  for (let i = 0; i < payload.length; i += CHUNK_SIZE) {
    const chunk = payload.slice(i, i + CHUNK_SIZE);
    const { data, error } = await supabase.from("leads").insert(chunk).select("*");
    if (error) throw error;
    if (data) insertedLeads.push(...data);
  }

  return {
    imported: insertedLeads.length,
    skipped: params.rows.length - insertedLeads.length,
    listId: targetListId,
    leads: insertedLeads,
  };
}
