import type { ReactNode } from "react";
import Link from "next/link";
import {
  Ban,
  CalendarCheck,
  CalendarClock,
  CalendarX,
  ClipboardList,
  FileSignature,
  Package,
  Receipt,
  Sparkles,
  UserPlus,
  Users,
  type LucideIcon,
} from "lucide-react";
import type { VisaoGeral } from "@/app/(app)/financeiro/dados-visao";
import { GraficoBarras } from "@/features/inicio/painel-ui";
import { formatarBRL } from "@/lib/dominio/dinheiro";
import { cn } from "@/lib/utils";
import { GraficoFluxo } from "./grafico-fluxo";

const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
const INDISPONIVEL = "Não carregou";

function Bloco({
  titulo,
  descricao,
  className,
  children,
}: {
  titulo: string;
  descricao?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={titulo} className={cn("flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4 shadow-sm", className)}>
      <div>
        <h2 className="font-titulo text-lg font-semibold text-ouro-escuro">{titulo}</h2>
        {descricao && <p className="text-sm text-muted-foreground">{descricao}</p>}
      </div>
      {children}
    </section>
  );
}

/** Cartão de quantidade + valor (o principal do painel). */
function CartaoQtd({
  icone: Icone,
  titulo,
  qtd,
  valor,
  detalhe,
  destaque = false,
  alerta = false,
}: {
  icone: LucideIcon;
  titulo: string;
  qtd: number | null;
  valor?: number | null;
  detalhe?: string;
  destaque?: boolean;
  alerta?: boolean;
}) {
  return (
    <section
      aria-label={titulo}
      className={cn(
        "flex flex-col gap-2 rounded-xl border p-4 shadow-sm",
        destaque ? "border-ouro-escuro bg-ouro-escuro text-white" : alerta ? "border-destructive/30 bg-destructive/5" : "bg-card",
      )}
    >
      <div className="flex items-center gap-2">
        <span
          aria-hidden
          className={cn(
            "inline-flex size-9 items-center justify-center rounded-lg",
            destaque ? "bg-white/15" : alerta ? "bg-destructive/10 text-destructive" : "bg-blush text-ouro-escuro",
          )}
        >
          <Icone className="size-5" />
        </span>
        <h3 className="text-sm font-medium">{titulo}</h3>
      </div>
      {qtd === null ? (
        <p className="text-sm">{INDISPONIVEL}</p>
      ) : (
        <>
          <p className="font-titulo text-3xl font-semibold tabular-nums">{qtd}</p>
          {valor !== undefined && valor !== null && (
            <p className={cn("text-base font-semibold tabular-nums", !destaque && "text-ouro-escuro")}>
              {formatarBRL(valor)}
            </p>
          )}
          {detalhe && <p className={cn("text-xs", destaque ? "text-white/80" : "text-muted-foreground")}>{detalhe}</p>}
        </>
      )}
    </section>
  );
}

/** Número pequeno com ícone (operação). */
function Mini({ icone: Icone, rotulo, valor }: { icone: LucideIcon; rotulo: string; valor: string | null }) {
  return (
    <li className="flex items-center gap-3 rounded-lg border bg-card p-3">
      <span aria-hidden className="inline-flex size-9 shrink-0 items-center justify-center rounded-lg bg-blush text-ouro-escuro">
        <Icone className="size-5" />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="font-titulo text-xl font-semibold tabular-nums">{valor ?? "—"}</span>
        <span className="text-xs text-muted-foreground">{valor === null ? INDISPONIVEL : rotulo}</span>
      </span>
    </li>
  );
}

/** Barras horizontais simples (um só tom; o número fica ao lado em texto). */
function BarrasLista({ itens, formatar }: { itens: { rotulo: string; valor: number; extra?: string }[]; formatar: (n: number) => string }) {
  const max = Math.max(1, ...itens.map((i) => i.valor));
  return (
    <ol className="flex flex-col gap-2">
      {itens.map((i) => (
        <li key={i.rotulo} className="flex flex-col gap-1">
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 truncate">{i.rotulo}</span>
            <span className="shrink-0 tabular-nums">
              <strong>{formatar(i.valor)}</strong>
              {i.extra && <span className="ml-2 text-muted-foreground">{i.extra}</span>}
            </span>
          </div>
          <div aria-hidden className="h-2 rounded-full bg-muted">
            <div className="h-2 rounded-full bg-ouro" style={{ width: `${Math.max(2, (i.valor / max) * 100)}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

/** Aba "Visão geral" do Financeiro (só a dona): tudo do período escolhido. */
export function VisaoGeralFinanceiro({ visao, rotuloPeriodo, hrefAgenda }: { visao: VisaoGeral; rotuloPeriodo: string; hrefAgenda: string }) {
  const a = visao.agendamentos;
  const fluxoTotais = visao.fluxo
    ? visao.fluxo.linhas.reduce(
        (t, l) => ({ entradas: t.entradas + l.entradas, saidas: t.saidas + l.saidas, saldo: t.saldo + l.saldo }),
        { entradas: 0, saidas: 0, saldo: 0 },
      )
    : null;
  const totalProfissionais = visao.profissionaisAtivos;

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-muted-foreground">
        {rotuloPeriodo} · valores pelo preço de cada serviço agendado.{" "}
        <Link href={hrefAgenda} className="font-medium text-ouro-escuro underline-offset-4 hover:underline">
          Ver agenda
        </Link>
      </p>

      {/* Agendamentos e valores */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <CartaoQtd
          destaque
          icone={CalendarClock}
          titulo="Agendados"
          qtd={a?.agendados.qtd ?? null}
          valor={a?.agendados.valor}
          detalhe="valor previsto (sem cancelados)"
        />
        <CartaoQtd
          icone={CalendarCheck}
          titulo="Atendidos"
          qtd={a?.atendidos.qtd ?? null}
          valor={a?.atendidos.valor}
          detalhe={a ? `Ticket médio ${formatarBRL(a.ticketMedio)}` : undefined}
        />
        <CartaoQtd
          icone={Sparkles}
          titulo="A realizar"
          qtd={a?.aRealizar.qtd ?? null}
          valor={a?.aRealizar.valor}
          detalhe="pendentes e confirmados"
        />
        <CartaoQtd
          alerta
          icone={CalendarX}
          titulo="Faltas e cancelamentos"
          qtd={a?.perdidos.qtd ?? null}
          valor={a?.perdidos.valor}
          detalhe={a ? `${a.taxaPerdidos.toLocaleString("pt-BR")}% do que foi marcado` : undefined}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Bloco
          titulo="Agendamentos"
          descricao={a?.agrupadoPor === "mes" ? "Quantidade por mês" : "Quantidade por dia"}
        >
          {a ? (
            a.serie.length > 0 ? (
              <GraficoBarras
                pontos={a.serie.map((p) => ({ dia: p.chave, valor: p.valor }))}
                rotulos={a.serie.map((p, i) => (i % Math.max(1, Math.ceil(a.serie.length / 8)) === 0 ? p.rotulo : ""))}
                formatar={(n) => plural(n, "agendamento", "agendamentos")}
                formatarCurto={(n) => String(n)}
                titulo="Agendamentos no período"
                descricao={`${plural(a.agendados.qtd, "agendamento", "agendamentos")} no período`}
              />
            ) : (
              <p className="text-sm text-muted-foreground">Sem agendamentos.</p>
            )
          ) : (
            <p className="text-sm">{INDISPONIVEL}</p>
          )}
        </Bloco>

        <Bloco titulo="Faturamento x custos" descricao="O que entrou (recebimentos) e o que saiu (contas pagas)">
          {visao.fluxo && fluxoTotais ? (
            visao.fluxo.linhas.length > 0 ? (
              <>
                <GraficoFluxo linhas={visao.fluxo.linhas} agrupar={visao.fluxo.agrupar} totais={fluxoTotais} />
                <p className="text-sm">
                  Entrou <strong className="tabular-nums">{formatarBRL(fluxoTotais.entradas)}</strong> · Saiu{" "}
                  <strong className="tabular-nums">{formatarBRL(fluxoTotais.saidas)}</strong> · Resultado{" "}
                  <strong className={cn("tabular-nums", fluxoTotais.saldo < 0 && "text-destructive")}>
                    {formatarBRL(fluxoTotais.saldo)}
                  </strong>
                </p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">Sem entradas ou saídas no período.</p>
            )
          ) : (
            <p className="text-sm">{INDISPONIVEL}</p>
          )}
        </Bloco>

        <Bloco titulo="Serviços mais feitos" descricao="Quantidade e valor previsto (sem faltas e cancelados)">
          {a ? (
            a.servicos.length > 0 ? (
              <BarrasLista
                itens={a.servicos.slice(0, 8).map((s) => ({ rotulo: s.nome, valor: s.qtd, extra: formatarBRL(s.valor) }))}
                formatar={(n) => `${n}×`}
              />
            ) : (
              <p className="text-sm text-muted-foreground">Nenhum serviço no período.</p>
            )
          ) : (
            <p className="text-sm">{INDISPONIVEL}</p>
          )}
        </Bloco>

        <Bloco
          titulo="Equipe"
          descricao={
            a && totalProfissionais !== null
              ? `${a.atendendoAgora} de ${plural(totalProfissionais, "profissional ativa", "profissionais ativas")} atendendo agora`
              : undefined
          }
        >
          {visao.profissionais ? (
            visao.profissionais.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-xs text-muted-foreground">
                    <tr>
                      <th className="py-1 font-medium">Profissional</th>
                      <th className="py-1 text-right font-medium">Agendados</th>
                      <th className="py-1 text-right font-medium">Atendidos</th>
                      <th className="py-1 text-right font-medium">Valor atendido</th>
                      <th className="py-1 text-right font-medium">Comissão</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visao.profissionais.map((p) => (
                      <tr key={p.id} className="border-t">
                        <td className="py-2">
                          <span className="flex items-center gap-2">
                            <span aria-hidden className="size-3 shrink-0 rounded-full" style={{ backgroundColor: p.cor }} />
                            {p.nome}
                          </span>
                        </td>
                        <td className="py-2 text-right tabular-nums">{p.agendados}</td>
                        <td className="py-2 text-right tabular-nums">{p.atendidos}</td>
                        <td className="py-2 text-right tabular-nums">{formatarBRL(p.valorAtendido)}</td>
                        <td className="py-2 text-right tabular-nums">{formatarBRL(p.comissao)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Sem atendimentos no período.</p>
            )
          ) : (
            <p className="text-sm">{INDISPONIVEL}</p>
          )}
        </Bloco>

        <Bloco titulo="Faltas e cancelamentos" descricao="O que deixou de acontecer no período">
          {a ? (
            <div className="flex flex-col gap-3">
              <ul className="grid grid-cols-2 gap-3">
                <Mini icone={CalendarX} rotulo={`Faltas · ${formatarBRL(a.faltas.valor)}`} valor={String(a.faltas.qtd)} />
                <Mini icone={Ban} rotulo={`Cancelamentos · ${formatarBRL(a.cancelados.valor)}`} valor={String(a.cancelados.qtd)} />
              </ul>
              {a.motivos.length > 0 ? (
                <>
                  <p className="text-sm font-medium">Motivos dos cancelamentos</p>
                  <BarrasLista
                    itens={a.motivos.map((m) => ({ rotulo: m.motivo, valor: m.qtd }))}
                    formatar={(n) => String(n)}
                  />
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Nenhum cancelamento no período.</p>
              )}
            </div>
          ) : (
            <p className="text-sm">{INDISPONIVEL}</p>
          )}
        </Bloco>

        <Bloco titulo="Operação" descricao="Fichas, clientes e insumos no período">
          <ul className="grid grid-cols-2 gap-3">
            <Mini icone={ClipboardList} rotulo="Anamneses preenchidas" valor={visao.operacao.anamneses === null ? null : String(visao.operacao.anamneses)} />
            <Mini icone={FileSignature} rotulo="Termos assinados" valor={visao.operacao.termos === null ? null : String(visao.operacao.termos)} />
            <Mini icone={UserPlus} rotulo="Clientes novas" valor={visao.operacao.clientesNovas === null ? null : String(visao.operacao.clientesNovas)} />
            <Mini
              icone={Receipt}
              rotulo="Compras de produtos (pagas)"
              valor={visao.operacao.comprasProdutos === null ? null : formatarBRL(visao.operacao.comprasProdutos)}
            />
            <Mini icone={Users} rotulo="Profissionais ativas" valor={totalProfissionais === null ? null : String(totalProfissionais)} />
            <Mini
              icone={Package}
              rotulo="Produtos abaixo do mínimo"
              valor={visao.estoqueBaixo === null ? null : String(visao.estoqueBaixo.length)}
            />
          </ul>
          {visao.estoqueBaixo && visao.estoqueBaixo.length > 0 && (
            <p className="text-sm text-muted-foreground">
              Repor: {visao.estoqueBaixo.slice(0, 5).map((p) => p.nome).join(", ")}
              {visao.estoqueBaixo.length > 5 ? "…" : ""}{" "}
              <Link href="/produtos" className="font-medium text-ouro-escuro underline-offset-4 hover:underline">
                Ver produtos
              </Link>
            </p>
          )}
        </Bloco>
      </div>
    </div>
  );
}
