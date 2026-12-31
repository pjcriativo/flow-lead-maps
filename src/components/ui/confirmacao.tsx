import { useEffect, useState } from "react";

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type Pedido = { mensagem: string; responder: (ok: boolean) => void };

let abrir: ((pedido: Pedido) => void) | null = null;

/** Substitui o confirm() do navegador por um pop-up central do sistema. */
export function pedirConfirmacao(mensagem: string): Promise<boolean> {
  return new Promise((responder) => {
    // Sem o pop-up montado, nada é confirmado.
    if (!abrir) return responder(false);
    abrir({ mensagem, responder });
  });
}

/** Montado uma única vez na raiz do app. */
export function ConfirmacaoHost() {
  const [pedido, setPedido] = useState<Pedido | null>(null);
  const [aberto, setAberto] = useState(false);

  useEffect(() => {
    abrir = (novo) => {
      setPedido((anterior) => {
        anterior?.responder(false);
        return novo;
      });
      setAberto(true);
    };
    return () => {
      abrir = null;
    };
  }, []);

  const responder = (ok: boolean) => {
    pedido?.responder(ok);
    setAberto(false);
  };

  return (
    <AlertDialog open={aberto} onOpenChange={(v) => !v && responder(false)}>
      <AlertDialogContent className="z-[200] max-h-[85vh] w-[calc(100%-2rem)] overflow-y-auto rounded-2xl border-[#1b2334] bg-[#0c101a] text-white">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-white">Confirmação</AlertDialogTitle>
          <AlertDialogDescription className="whitespace-pre-line text-slate-300">
            {pedido?.mensagem}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="border-white/10 bg-transparent text-white hover:bg-white/5 hover:text-white">
            Cancelar
          </AlertDialogCancel>
          <AlertDialogAction onClick={() => responder(true)}>Confirmar</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
