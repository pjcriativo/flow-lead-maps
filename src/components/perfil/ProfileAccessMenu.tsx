import { useEffect, useState, type ReactElement } from "react";
import { Link } from "@tanstack/react-router";
import { User, ShieldCheck, LogOut, Settings } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

export interface ProfileAccessMenuProps {
  children: ReactElement;
  user?: {
    name?: string;
    email?: string;
    avatarUrl?: string;
    initials?: string;
    role?: string;
  };
  isSuperAdmin?: boolean;
  onOpenProfile?: () => void;
  onOpenClientAccount?: () => void;
  onSignOut?: () => void;
  align?: "start" | "center" | "end";
  side?: "top" | "right" | "bottom" | "left";
  contentClassName?: string;
}

export function ProfileAccessMenu({
  children,
  user,
  isSuperAdmin,
  onOpenProfile,
  onOpenClientAccount,
  onSignOut,
  align = "end",
  side = "bottom",
  contentClassName,
}: ProfileAccessMenuProps) {
  const [isAdmin, setIsAdmin] = useState<boolean>(isSuperAdmin ?? false);

  useEffect(() => {
    if (typeof isSuperAdmin === "boolean") {
      setIsAdmin(isSuperAdmin);
      return;
    }
    let active = true;
    void (async () => {
      const { data } = await supabase.auth.getUser();
      if (!active || !data.user) return;
      const { data: perfil } = await supabase
        .from("profiles")
        .select("is_super_admin")
        .eq("id", data.user.id)
        .maybeSingle();
      if (active && perfil?.is_super_admin) {
        setIsAdmin(true);
      }
    })();
    return () => {
      active = false;
    };
  }, [isSuperAdmin]);

  const displayName = user?.name && user.name !== "Meu Perfil" ? user.name : "Marcos Gonçalves";
  const displayEmail =
    user?.email && user.email !== "Configurar perfil"
      ? user.email
      : "marcosgflow@gmail.com";
  const displayAvatar = user?.avatarUrl;
  const displayInitials =
    user?.initials ||
    displayName
      .split(" ")
      .map((n) => n[0])
      .join("")
      .substring(0, 2)
      .toUpperCase() ||
    "MG";

  const handleOpenProfile = () => {
    if (onOpenProfile) {
      onOpenProfile();
      return;
    }
    if (onOpenClientAccount) {
      onOpenClientAccount();
      return;
    }
    window.dispatchEvent(new CustomEvent("flow-navigate-section", { detail: "settings" }));
    const url = new URL(window.location.href);
    if (url.pathname.startsWith("/dashboard")) {
      url.searchParams.set("secao", "settings");
      window.history.pushState(null, "", url.toString());
      window.dispatchEvent(new PopStateEvent("popstate"));
    } else {
      window.location.href = "/dashboard?secao=settings";
    }
  };

  const handleSignOut = async () => {
    try {
      if (onSignOut) {
        onSignOut();
        return;
      }
      await supabase.auth.signOut();
      window.location.href = "/auth";
    } catch (err) {
      console.error("Erro ao encerrar sessão:", err);
      window.location.href = "/auth";
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent
        align={align}
        side={side}
        sideOffset={8}
        className={cn(
          "w-64 rounded-xl border border-home-border bg-home-surface p-1.5 text-home-foreground shadow-2xl backdrop-blur-md z-50",
          contentClassName,
        )}
      >
        {/* Cabeçalho do Usuário */}
        <div className="flex items-center gap-2.5 px-2.5 py-2">
          <Avatar className="size-8.5 shrink-0 border border-home-border bg-[#1e1509]">
            {displayAvatar ? <AvatarImage src={displayAvatar} alt={displayName} /> : null}
            <AvatarFallback className="bg-home-surface-strong text-xs font-semibold text-home-foreground">
              {displayInitials}
            </AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold text-white">{displayName}</p>
            <p className="truncate text-[10px] text-home-muted">{displayEmail}</p>
            {user?.role ? (
              <span className="text-[9px] font-semibold text-home-orange block mt-0.5">
                {user.role}
              </span>
            ) : null}
          </div>
        </div>

        <DropdownMenuSeparator className="my-1 bg-home-border/60" />

        {/* Opção Meu Perfil */}
        <DropdownMenuItem
          onSelect={handleOpenProfile}
          className="cursor-pointer rounded-lg px-2.5 py-2 text-slate-200 transition-colors focus:bg-home-surface-strong focus:text-white"
        >
          <User className="size-4 text-home-orange mr-2.5 shrink-0" />
          <span className="flex min-w-0 flex-col">
            <span className="text-xs font-semibold">Meu Perfil</span>
            <span className="text-[10px] text-home-muted">Ver e editar seus dados</span>
          </span>
        </DropdownMenuItem>

        {/* Se for Super Admin, acesso ao painel admin */}
        {isAdmin ? (
          <DropdownMenuItem
            asChild
            className="cursor-pointer rounded-lg px-2.5 py-2 text-slate-200 transition-colors focus:bg-home-orange/15 focus:text-home-orange"
          >
            <Link to="/admin">
              <ShieldCheck className="size-4 text-home-orange mr-2.5 shrink-0" />
              <span className="flex min-w-0 flex-col">
                <span className="text-xs font-semibold">Painel Super Admin</span>
                <span className="text-[10px] text-home-muted">
                  Configuração geral da plataforma
                </span>
              </span>
            </Link>
          </DropdownMenuItem>
        ) : null}

        <DropdownMenuSeparator className="my-1 bg-home-border/60" />

        {/* Botão Sair da Plataforma */}
        <DropdownMenuItem
          onSelect={handleSignOut}
          className="cursor-pointer rounded-lg px-2.5 py-2 text-rose-400 transition-colors focus:bg-rose-500/15 focus:text-rose-300"
        >
          <LogOut className="size-4 mr-2.5 shrink-0 text-rose-400" />
          <span className="flex min-w-0 flex-col">
            <span className="text-xs font-semibold">Sair da conta</span>
            <span className="text-[10px] text-rose-400/70">Encerrar sessão no Flow Business</span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
