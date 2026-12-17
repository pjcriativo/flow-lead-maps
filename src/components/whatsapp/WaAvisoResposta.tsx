import { useEffect } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { pedirAbrirConversa } from "@/lib/abrir-conversa";
import { getActiveOrganizationContext } from "@/lib/active-organization";
import { formatarNumeroWhatsapp } from "@/services/whatsapp";

const INTERVALO_MS = 15_000;

/** Aviso no canto da ferramenta quando um contato de campanha responde. Sem aviso do navegador. */
export function WaAvisoResposta() {
  useEffect(() => {
    let ativo = true;
    let timer: ReturnType<typeof setTimeout>;
    // Só o que chegar depois de abrir a ferramenta.
    let desde = new Date().toISOString();

    const conferir = async (orgId: string) => {
      if (document.visibilityState === "visible") {
        const { data } = await supabase
          .from("wa_mensagens")
          .select("conversa_id,nome_contato,numero,texto,criado_em")
          .eq("org_id", orgId)
          .eq("direcao", "in")
          .not("campanha_id", "is", null)
          .gt("criado_em", desde)
          .order("criado_em", { ascending: true })
          .limit(5);
        if (!ativo) return;
        for (const m of data ?? []) {
          desde = m.criado_em;
          const conversaId = m.conversa_id;
          if (!conversaId) continue;
          toast(m.nome_contato || formatarNumeroWhatsapp(m.numero ?? ""), {
            id: `resposta-${conversaId}`,
            description: (m.texto || "Enviou uma mídia").slice(0, 120),
            position: "bottom-right",
            duration: 20_000,
            action: { label: "Abrir conversa", onClick: () => pedirAbrirConversa(conversaId) },
          });
        }
      }
      if (ativo) timer = setTimeout(() => void conferir(orgId), INTERVALO_MS);
    };

    void getActiveOrganizationContext()
      .then((org) => {
        if (ativo) void conferir(org.orgId);
      })
      .catch(() => undefined);
    return () => {
      ativo = false;
      clearTimeout(timer);
    };
  }, []);

  return null;
}
