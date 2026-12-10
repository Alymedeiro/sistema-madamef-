import type { ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowUpRight, ChevronRight, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import type { Alerta, EstadoAgenda } from "./indicadores";

/** Faixa de atenção no topo: o que precisa ser resolvido, cada item com atalho. */
export function FaixaAtencao({ alertas, falhou }: { alertas: Alerta[]; falhou: boolean }) {
  if (alertas.length === 0 && !falhou) {
    return (
      <p className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800">
        ✓ Tudo em dia por aqui.
      </p>
    );
  }
  return (
    <section aria-label="Precisa de atenção" className="overflow-hidden rounded-xl border border-destructive/30 bg-card shadow-sm">
      <h2 className="flex items-center gap-2 bg-destructive px-4 py-3 text-sm font-semibold text-white">
        <AlertTriangle aria-hidden className="size-4" />
        Precisa de atenção{alertas.length > 0 ? ` · ${alertas.length}` : ""}
      </h2>
      <ul className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">
        {alertas.map((a) => (
          <li key={a.id}>
            <Link
              href={a.href}
              className="flex min-h-12 items-center justify-between gap-2 rounded-lg border bg-card px-3 py-2 text-sm font-medium hover:bg-accent/50"
            >
              <span className="min-w-0">{a.texto}</span>
              <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
            </Link>
          </li>
        ))}
      </ul>
      {falhou && (
        <p role="alert" className="px-4 pb-3 text-sm text-destructive">
          Alguns avisos não carregaram. Atualize a página para tentar de novo.
        </p>
      )}
    </section>
  );
}

/** Cartão grande de dinheiro (só a dona). */
export function CartaoDinheiro({
  icone: Icone,
  titulo,
  valor,
  detalhe,
  href,
  destaque = false,
  negativo = false,
}: {
  icone: LucideIcon;
  titulo: string;
  /** null = não carregou. */
  valor: string | null;
  detalhe?: ReactNode;
  href?: string;
  destaque?: boolean;
  negativo?: boolean;
}) {
  const conteudo = (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2">
          <span
            aria-hidden
            className={cn(
              "inline-flex size-9 items-center justify-center rounded-lg",
              destaque ? "bg-white/15" : "bg-blush text-ouro-escuro",
            )}
          >
            <Icone className="size-5" />
          </span>
          <span className="text-sm font-medium">{titulo}</span>
        </span>
        {href && (
          <ArrowUpRight
            aria-hidden
            className={cn("size-5 rounded-full p-0.5", destaque ? "bg-white text-ouro-escuro" : "border text-muted-foreground")}
          />
        )}
      </div>
      <span
        className={cn(
          "font-titulo text-3xl font-semibold tabular-nums",
          negativo && !destaque && "text-destructive",
        )}
      >
        {valor ?? "—"}
      </span>
      <span className={cn("min-h-4 text-xs", destaque ? "text-white/85" : "text-muted-foreground")}>
        {valor === null ? "Não carregou" : detalhe}
      </span>
    </>
  );
  const classe = cn(
    "flex min-h-36 flex-col justify-between gap-2 rounded-2xl border p-4 shadow-sm",
    destaque ? "border-ouro-escuro bg-ouro-escuro text-white" : "bg-card",
    href && "outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring",
    href && !destaque && "hover:bg-accent/40",
  );
  return href ? (
    <Link href={href} className={classe} aria-label={`${titulo}: ${valor ?? "não carregou"}`}>
      {conteudo}
    </Link>
  ) : (
    <section aria-label={titulo} className={classe}>
      {conteudo}
    </section>
  );
}

const FAIXAS: { chave: keyof Omit<EstadoAgenda, "total">; rotulo: string; cor: string }[] = [
  { chave: "atendidos", rotulo: "Atendidos", cor: "bg-emerald-600" },
  { chave: "emAtendimento", rotulo: "Em atendimento", cor: "bg-ouro-escuro" },
  { chave: "confirmados", rotulo: "Confirmados", cor: "bg-sky-600" },
  { chave: "pendentes", rotulo: "Aguardando confirmação", cor: "bg-amber-400" },
  { chave: "faltas", rotulo: "Faltas", cor: "bg-destructive" },
];

/** "Agenda de hoje agora": barra colorida + os números de cada situação. */
export function AgendaAgora({ estado, href }: { estado: EstadoAgenda | null; href: string }) {
  return (
    <section aria-label="Agenda de hoje" className="flex flex-col gap-3 rounded-2xl border bg-card p-4 shadow-sm">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="font-titulo text-lg font-semibold text-ouro-escuro">Agenda de hoje</h2>
          <p className="text-sm text-muted-foreground">
            {estado === null
              ? "Não carregou"
              : `${estado.total} ${estado.total === 1 ? "atendimento" : "atendimentos"}`}
          </p>
        </div>
        <Link href={href} className="inline-flex min-h-11 items-center text-sm font-medium text-ouro-escuro underline-offset-4 hover:underline">
          Ver agenda
        </Link>
      </div>
      {estado && estado.total > 0 && (
        <div aria-hidden className="flex h-3 overflow-hidden rounded-full bg-muted">
          {FAIXAS.map((f) =>
            estado[f.chave] > 0 ? (
              <span key={f.chave} className={f.cor} style={{ width: `${(estado[f.chave] / estado.total) * 100}%` }} />
            ) : null,
          )}
        </div>
      )}
      {estado && (
        <ul className="grid grid-cols-2 gap-2 sm:grid-cols-5">
          {FAIXAS.map((f) => (
            <li key={f.chave} className="flex items-center gap-3 rounded-xl bg-muted/50 p-3">
              <span aria-hidden className={cn("size-3 shrink-0 rounded-full", f.cor)} />
              <span className="flex flex-col">
                <span className="font-titulo text-2xl font-semibold tabular-nums">{estado[f.chave]}</span>
                <span className="text-xs text-muted-foreground">{f.rotulo}</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Número com ícone (cartões menores). `alerta` pinta de vermelho claro. */
export function TileNumero({
  icone: Icone,
  valor,
  rotulo,
  detalhe,
  href,
  alerta = false,
}: {
  icone: LucideIcon;
  valor: string | null;
  rotulo: string;
  detalhe?: string;
  href?: string;
  alerta?: boolean;
}) {
  const conteudo = (
    <>
      <span
        aria-hidden
        className={cn(
          "inline-flex size-9 items-center justify-center rounded-lg",
          alerta ? "bg-destructive text-white" : "bg-blush text-ouro-escuro",
        )}
      >
        <Icone className="size-5" />
      </span>
      <span className={cn("font-titulo text-2xl font-semibold tabular-nums", alerta && "text-destructive")}>
        {valor ?? "—"}
      </span>
      <span className="text-sm text-muted-foreground">{valor === null ? "Não carregou" : rotulo}</span>
      {detalhe && valor !== null && <span className="text-xs text-muted-foreground">{detalhe}</span>}
    </>
  );
  const classe = cn(
    "flex min-h-32 flex-col gap-1 rounded-2xl border p-4 shadow-sm",
    alerta ? "border-destructive/30 bg-destructive/5" : "bg-card",
    href && "outline-none hover:bg-accent/40 focus-visible:ring-[3px] focus-visible:ring-ring",
  );
  return (
    <li className="list-none">
      {href ? (
        <Link href={href} className={classe}>
          {conteudo}
        </Link>
      ) : (
        <div className={classe}>{conteudo}</div>
      )}
    </li>
  );
}
