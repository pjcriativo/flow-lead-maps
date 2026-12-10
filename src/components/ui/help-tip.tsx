import { useRef, useState } from "react";
import { CircleHelp } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { HELP_TUTORIALS, type HelpTutorial, type HelpTutorialId } from "@/lib/help-tutorials";
import { cn } from "@/lib/utils";

interface HelpTipProps {
  id: HelpTutorialId;
  className?: string;
  align?: "start" | "center" | "end";
}

/**
 * Bolinha "?" com mini-tutorial: abre ao passar o mouse (desktop) e ao clicar/tocar (mobile/teclado).
 */
export function HelpTip({ id, className, align = "start" }: HelpTipProps) {
  const [open, setOpen] = useState(false);
  const closeTimerRef = useRef<number | null>(null);
  const tutorial: HelpTutorial = HELP_TUTORIALS[id];

  const cancelClose = () => {
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  };

  const handleMouseEnter = () => {
    cancelClose();
    setOpen(true);
  };

  const handleMouseLeave = () => {
    cancelClose();
    closeTimerRef.current = window.setTimeout(() => {
      setOpen(false);
    }, 150);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          onMouseEnter={handleMouseEnter}
          onMouseLeave={handleMouseLeave}
          onClick={(event) => {
            event.stopPropagation();
            setOpen((prev) => !prev);
          }}
          aria-label={`Ajuda: ${tutorial.titulo}`}
          className={cn(
            "inline-flex size-5 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.03] text-home-muted transition-colors hover:border-home-orange/60 hover:text-home-orange focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-home-orange",
            open && "border-home-orange/60 text-home-orange",
            className,
          )}
        >
          <CircleHelp className="size-3.5" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align={align}
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className="z-[80] w-80 max-w-[calc(100vw-2rem)] space-y-2.5 border border-white/15 bg-[#121724] p-3.5 text-xs leading-relaxed text-white shadow-2xl"
      >
        <p className="text-sm font-bold text-white">{tutorial.titulo}</p>
        <div>
          <p className="font-semibold text-home-orange">Como funciona</p>
          <p className="mt-0.5 text-white/80">{tutorial.comoFunciona}</p>
        </div>
        <div>
          <p className="font-semibold text-home-orange">Como configurar</p>
          <ul className="mt-1 list-disc space-y-1 pl-4 text-white/85">
            {tutorial.comoConfigurar.map((passo) => (
              <li key={passo}>{passo}</li>
            ))}
          </ul>
        </div>
        {tutorial.atencao ? (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-[11px] text-amber-200">
            <span className="font-semibold">Atenção: </span>
            {tutorial.atencao}
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
