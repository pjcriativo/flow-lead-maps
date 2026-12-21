// Agenda interna do Flow Business: regras puras (sem banco, sem rede) para o SDR e o worker de
// lembretes. Tudo em horário de Brasília. Sem Google Calendar e sem link fixo de reunião.
const FUSO = "America/Sao_Paulo";

export type Horario = { inicio: string; fim: string };

function semAcento(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

/** Quer marcar reunião/ligação/conversa (agenda), não só receber proposta. */
export function quererReuniao(texto: string): boolean {
  const t = semAcento(texto);
  return /\b(marcar|agendar|combinar|bater)\b.{0,25}\b(reuniao|call|conversa|papo|ligacao|video ?chamada|horario)\b|\b(reuniao|call|video ?chamada)\b|\bhorario(s)? (livre|disponivel|disponiveis)\b|\bquando (voce|vcs|vocês|voces) (pode|podem|consegue|conseguem)\b/.test(
    t,
  );
}

export function pedidoDeCancelarReuniao(texto: string): boolean {
  const t = semAcento(texto);
  return /\b(cancel\w+|desmarc\w+|nao (vou|vai|consigo|poderei|posso) (mais )?(participar|ir|comparecer|estar)|nao (precisa|precisamos) (mais )?(da )?reuniao)\b/.test(
    t,
  );
}

export function pedidoDeRemarcar(texto: string): boolean {
  const t = semAcento(texto);
  return /\b(remarc\w+|reagend\w+|outro (dia|horario)|mudar (o )?(dia|horario|a data)|trocar (o )?(dia|horario)|adiar|passar (para|pra) outro)\b/.test(
    t,
  );
}

/** Há conversa de agenda em andamento: a pessoa fala de reunião ou o atendente acabou de oferecer horários. */
export function contextoDeAgenda(
  texto: string,
  historico: Array<{ role: "user" | "assistant"; content: string }>,
): boolean {
  if (quererReuniao(texto) || pedidoDeRemarcar(texto)) return true;
  const ultimasDoAtendente = historico.filter((m) => m.role === "assistant").slice(-2);
  return ultimasDoAtendente.some(
    (m) =>
      /\b\d{1,2}(:|h)\d{0,2}\b/.test(m.content) && /reuni|call|hor[aá]rio|agend/i.test(m.content),
  );
}

export function formatarHorario(iso: string): string {
  const d = new Date(iso);
  const dia = new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO,
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
  }).format(d);
  const hora = new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return `${dia} às ${hora}`;
}

function chaveDoDia(iso: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(new Date(iso));
}

/** Escolhe poucos horários espalhados por dias diferentes (primeiro um por dia, depois completa). */
export function escolherHorarios(livres: Horario[], quantos: number): Horario[] {
  const porDia = new Map<string, Horario[]>();
  for (const h of livres) {
    const k = chaveDoDia(h.inicio);
    porDia.set(k, [...(porDia.get(k) ?? []), h]);
  }
  const escolhidos: Horario[] = [];
  for (const lista of porDia.values()) {
    if (escolhidos.length >= quantos) break;
    // meio da manhã ou do começo da tarde costuma ser o mais aceito: pega o primeiro a partir das 10h
    const preferido = lista.find((h) => Number(horaLocal(h.inicio)) >= 10) ?? lista[0];
    escolhidos.push(preferido);
  }
  for (const h of livres) {
    if (escolhidos.length >= quantos) break;
    if (!escolhidos.includes(h)) escolhidos.push(h);
  }
  return escolhidos.sort((a, b) => a.inicio.localeCompare(b.inicio));
}

function horaLocal(iso: string): string {
  return new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO,
    hour: "2-digit",
    hour12: false,
  }).format(new Date(iso));
}

/** "AAAA-MM-DD HH:MM" no horário de Brasília: é como os horários livres aparecem no prompt. */
export function horarioLocal(iso: string): string {
  const d = new Date(iso);
  const dia = new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(d);
  const hora = new Intl.DateTimeFormat("en-GB", {
    timeZone: FUSO,
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(d);
  return `${dia} ${hora}`;
}

/** Lista dos horários livres por dia, no formato que o modelo recebe. */
export function listaDeHorarios(livres: Horario[], maxDias = 5): string {
  const porDia = new Map<string, string[]>();
  for (const h of livres) {
    const [dia, hora] = horarioLocal(h.inicio).split(" ");
    porDia.set(dia, [...(porDia.get(dia) ?? []), hora]);
  }
  return [...porDia.entries()]
    .slice(0, maxDias)
    .map(([dia, horas]) => `${dia}: ${horas.join(" ")}`)
    .join("\n");
}

/** O horário escolhido pelo modelo só vale se for exatamente um dos horários livres informados. */
export function horarioValido(escolhido: unknown, livres: Horario[]): Horario | null {
  if (typeof escolhido !== "string" || !escolhido.trim()) return null;
  const alvo = escolhido.trim().replace("T", " ").slice(0, 16);
  return livres.find((h) => horarioLocal(h.inicio) === alvo) ?? null;
}

export type TipoLembrete = "d1" | "h2" | "m10" | "m10_vendedor";

/** Texto de cada lembrete. O do vendedor lembra de abrir a sala do Meet e mandar o convite pela
 *  conversa do sistema; o sistema não cria nem guarda link de reunião. */
export function textoDoLembrete(
  tipo: TipoLembrete,
  dados: { quando: string; titulo: string; linkConversa: string; empresa?: string | null },
): string {
  const quando = formatarHorario(dados.quando);
  if (tipo === "d1") {
    return `Olá! Passando para lembrar da nossa reunião amanhã, ${quando}. Qualquer imprevisto, é só me avisar por aqui que a gente remarca.`;
  }
  if (tipo === "h2") {
    return `Oi! A nossa reunião é daqui a 2 horas (${quando}). Você confirma que consegue participar? Responda "sim" para confirmar ou me diga se precisa remarcar.`;
  }
  if (tipo === "m10") {
    return `Falta pouco: nossa reunião começa em 10 minutos. Está tudo certo por aí? Já já te envio o convite com o link da sala.`;
  }
  return [
    `*[Alerta do vendedor]* ⏰ *Reunião em 10 minutos*`,
    dados.empresa ? `• *Empresa:* ${dados.empresa}` : null,
    `• *Quando:* ${quando}`,
    `• *O que fazer agora:* abra a sala do Google Meet e envie o convite ao cliente pela conversa do sistema.`,
    `• *Abrir no sistema:* ${dados.linkConversa}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** Lembrete atrasado demais não sai: 1 dia antes vale até 3 h depois do previsto; os outros, 5 min. */
export function aindaVale(tipo: TipoLembrete, enviarEm: string, agora = Date.now()): boolean {
  const atraso = agora - new Date(enviarEm).getTime();
  const limite = tipo === "d1" ? 3 * 3600_000 : 5 * 60_000;
  return atraso <= limite;
}
