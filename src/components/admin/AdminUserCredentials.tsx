import { useState } from "react";
import { Copy, KeyRound, Link2, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { adminAcao } from "@/services/admin";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

/** Senha temporária forte (sem caracteres ambíguos), gerada com o CSPRNG do navegador. */
function gerarSenhaTemporaria(tamanho = 14): string {
  const bytes = new Uint32Array(tamanho);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (n) => ALFABETO[n % ALFABETO.length]).join("");
}

async function copiar(texto: string, rotulo: string) {
  try {
    await navigator.clipboard.writeText(texto);
    toast.success(`${rotulo} copiado.`);
  } catch {
    toast.error("Não foi possível copiar. Selecione e copie manualmente.");
  }
}

/** Acesso do cliente: nova senha ou link de recuperação, gerados pelo admin (não dependem de e-mail). */
export function AdminUserCredentials({
  userId,
  email,
  protegida,
}: {
  userId: string;
  email: string;
  protegida: boolean;
}) {
  const [busy, setBusy] = useState<"senha" | "link" | null>(null);
  const [senha, setSenha] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);

  const definirSenha = async () => {
    const nova = gerarSenhaTemporaria();
    setBusy("senha");
    try {
      const r = await adminAcao("user_password_set", { user_id: userId, senha: nova });
      if (!r.ok) return toast.error(r.detalhe ?? r.reason ?? "Não foi possível definir a senha.");
      setSenha(nova);
      setLink(null);
      toast.success("Senha definida. Ela só aparece agora: repasse ao cliente.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao definir a senha.");
    } finally {
      setBusy(null);
    }
  };

  const gerarLink = async () => {
    setBusy("link");
    try {
      const r = await adminAcao("user_recovery_link", { user_id: userId });
      if (!r.ok || typeof r.link !== "string")
        return toast.error(r.detalhe ?? r.reason ?? "Não foi possível gerar o link.");
      setLink(r.link);
      setSenha(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Erro ao gerar o link.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card className="border-[#232732] bg-[#0E1015] text-slate-100 shadow-none">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-sm text-white">
          <KeyRound className="h-4 w-4 text-[#F97316]" />
          Senha e recuperação de acesso
        </CardTitle>
        <CardDescription className="text-slate-400">
          Para {email}. A senha atual nunca é exibida; aqui você define uma nova ou gera um link de
          recuperação de uso único.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {protegida ? (
          <p className="text-xs text-slate-400">
            Conta de super admin: altere a senha pelo seu próprio perfil.
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={busy !== null}
              onClick={definirSenha}
              className="border-[#232732] bg-[#161820] text-slate-200 hover:border-[#F97316]/40 hover:text-white"
            >
              {busy === "senha" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <KeyRound className="mr-2 h-4 w-4 text-[#F97316]" />
              )}
              Gerar nova senha
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={busy !== null}
              onClick={gerarLink}
              className="border-[#232732] bg-[#161820] text-slate-200 hover:border-[#F97316]/40 hover:text-white"
            >
              {busy === "link" ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Link2 className="mr-2 h-4 w-4 text-[#F97316]" />
              )}
              Gerar link de recuperação
            </Button>
          </div>
        )}

        {senha && (
          <div className="flex items-center gap-2">
            <Input
              readOnly
              value={senha}
              className="border-[#232732] bg-[#0B0C0E] font-mono text-white"
              aria-label="Nova senha"
            />
            <Button size="sm" variant="secondary" onClick={() => copiar(senha, "Senha")}>
              <Copy className="mr-2 h-4 w-4" />
              Copiar
            </Button>
          </div>
        )}
        {link && (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Input readOnly value={link} className="font-mono text-xs" aria-label="Link" />
              <Button size="sm" variant="secondary" onClick={() => copiar(link, "Link")}>
                <Copy className="mr-2 h-4 w-4" />
                Copiar
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              Link de uso único e curta duração. Envie só ao titular da conta.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
