import {
  Globe,
  Users,
  Zap,
  Bot,
  FileText,
  Sliders,
  MessageSquare,
} from "lucide-react";

interface ComparativoRow {
  label: string;
  icon: typeof Globe;
  iniciante: string;
  agencia: string;
  expert: string;
  enterprise: string;
}

const ROWS: ComparativoRow[] = [
  {
    label: "Canais de prospecção",
    icon: Globe,
    iniciante: "1",
    agencia: "3",
    expert: "5",
    enterprise: "Ilimitados",
  },
  {
    label: "Leads/mês",
    icon: Users,
    iniciante: "500",
    agencia: "5.000",
    expert: "15.000",
    enterprise: "Personalizado",
  },
  {
    label: "Créditos de IA",
    icon: Zap,
    iniciante: "1.000",
    agencia: "10.000",
    expert: "30.000",
    enterprise: "Personalizado",
  },
  {
    label: "Agentes de IA",
    icon: Bot,
    iniciante: "1",
    agencia: "3",
    expert: "8",
    enterprise: "Personalizado",
  },
  {
    label: "Propostas/mês",
    icon: FileText,
    iniciante: "20",
    agencia: "100",
    expert: "300",
    enterprise: "Alto volume",
  },
  {
    label: "Automações",
    icon: Sliders,
    iniciante: "Básicas",
    agencia: "Avançadas",
    expert: "Ilimitadas",
    enterprise: "Sob medida",
  },
  {
    label: "Suporte",
    icon: MessageSquare,
    iniciante: "Chat",
    agencia: "Prioritário",
    expert: "Prioritário",
    enterprise: "Dedicado",
  },
];

export function ComparativoPlanosSection() {
  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-6 pb-20">
      {/* Título da Seção */}
      <div className="mb-8">
        <div className="inline-flex items-center gap-2 rounded-full border border-[#ff6200]/40 bg-[#ff6200]/10 px-3.5 py-1 text-[11px] font-bold tracking-wider uppercase text-[#ff8c42] mb-3">
          COMPARATIVO
        </div>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
          Compare os planos de forma{" "}
          <span className="text-[#ff6200]">rápida e clara.</span>
        </h2>
      </div>

      {/* Tabela Comparativa Compacta */}
      <div className="overflow-x-auto rounded-3xl border border-white/[0.08] bg-[#080d16] p-1 sm:p-2 shadow-2xl">
        <table className="w-full min-w-[640px] text-left text-xs sm:text-sm">
          <thead>
            <tr className="border-b border-white/[0.08] text-slate-400 font-semibold">
              <th className="py-4 px-4 sm:px-6 font-bold text-white">Recursos</th>
              <th className="py-4 px-4 text-center font-bold text-slate-200">Iniciante</th>
              <th className="py-4 px-4 text-center font-bold text-[#ff6200] bg-[#ff6200]/[0.06] rounded-t-xl">
                Agência
              </th>
              <th className="py-4 px-4 text-center font-bold text-slate-200">Expert</th>
              <th className="py-4 px-4 text-center font-bold text-slate-200">Enterprise</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05]">
            {ROWS.map((row, idx) => {
              const Icon = row.icon;
              return (
                <tr key={idx} className="hover:bg-white/[0.02] transition-colors">
                  <td className="py-3.5 px-4 sm:px-6 font-medium text-slate-200 flex items-center gap-2.5">
                    <Icon className="h-4 w-4 text-[#ff6200] shrink-0" />
                    <span>{row.label}</span>
                  </td>
                  <td className="py-3.5 px-4 text-center text-slate-300">
                    {row.iniciante}
                  </td>
                  <td className="py-3.5 px-4 text-center font-semibold text-white bg-[#ff6200]/[0.06]">
                    {row.agencia}
                  </td>
                  <td className="py-3.5 px-4 text-center text-slate-300">
                    {row.expert}
                  </td>
                  <td className="py-3.5 px-4 text-center text-slate-300">
                    {row.enterprise}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

