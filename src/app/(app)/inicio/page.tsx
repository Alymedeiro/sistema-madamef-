import {
  carregarAlertasWhatsapp,
  contarPedidosAtendimento,
  type AlertasWhatsapp,
} from "@/app/(app)/mensagens/dados";
import { previstoDoDia } from "@/app/(app)/financeiro/dados-visao";
import { carregarContasVencendo } from "@/features/avisos/dados";
import {
  aguardandoConfirmacao,
  aniversariantesDaSemana,
  atendidosSemPagamento,
  atendidosSemTermo,
  atendimentosDaSemana,
  atendimentosDoDia,
  carregarCrmInicio,
  carregarDinheiroMes,
  carregarFinanceiroInicio,
  carregarOperacaoMes,
  pedidosAguardando,
  produtosComEstoqueBaixo,
} from "@/features/inicio/dados";
import { AgendaAgora, CartaoDinheiro, FaixaAtencao, TileNumero } from "@/features/inicio/dashboard-ui";
import { estadoDaAgenda, montarAlertas, proximoAtendimento } from "@/features/inicio/indicadores";
import {
  carregarCartao,
  diasDaSemana,
  primeiroNome,
  saudacaoPorHora,
  somarDias,
} from "@/features/inicio/painel";
import { AgendaHoje, BlocoCrm, GraficoBarras, Quadro } from "@/features/inicio/painel-ui";
import {
  CalendarDays,
  CalendarX,
  HandCoins,
  Inbox,
  MessageCircle,
  Receipt,
  TrendingUp,
  UserPlus,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { formatarBRL } from "@/lib/dominio/dinheiro";
import { exigirPerfil } from "@/lib/sessao";
import { createClient } from "@/lib/supabase/server";

export const metadata = { title: "Início | Madame Fê Clinic" };

const INICIAIS_SEMANA = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];

/** Valor curto em cima da barra (o título já diz que é em R$): "850", "1,2 mil". */
function valorCurto(centavos: number): string {
  const reais = centavos / 100;
  if (reais >= 1000) {
    return `${(reais / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil`;
  }
  return Math.round(reais).toLocaleString("pt-BR");
}

/** Variação do faturamento em texto (no cartão escuro, sem cor de alerta). */
function variacaoTexto(v: number | null): string {
  if (v === null) return "Sem comparação com o mês passado";
  if (v === 0) return "Igual ao mês passado";
  return `${v > 0 ? "▲" : "▼"} ${Math.abs(v).toLocaleString("pt-BR")}% vs mês passado`;
}

export default async function InicioPage() {
  const [{ colaborador }, supabase] = await Promise.all([exigirPerfil(), createClient()]);
  const agora = new Date();
  const { hoje, amanha, fimSemana, seteDiasAtras } = diasDaSemana(agora);
  const ehDona = colaborador.perfil === "dona";
  const gerencia = ehDona || colaborador.perfil === "recepcao";

  // Cada quadro carrega por conta própria: uma falha não apaga o painel.
  const sem: AlertasWhatsapp = { desconectado: false, semChaves: false, falhas: 0, respostas: [] };
  const [
    dia,
    semana,
    financeiro,
    pendentes,
    semPagamento,
    aniversarios,
    estoque,
    semTermo,
    online,
    vencendo,
    whatsapp,
    crm,
    pedidosEquipe,
    previsto,
    operacao,
    dinheiro,
  ] = await Promise.all([
    carregarCartao(atendimentosDoDia(supabase, hoje)),
    carregarCartao(atendimentosDaSemana(supabase, hoje)),
    carregarCartao(carregarFinanceiroInicio(supabase, colaborador.perfil, hoje)),
    carregarCartao(gerencia ? aguardandoConfirmacao(supabase, hoje, amanha) : Promise.resolve([])),
    carregarCartao(gerencia ? atendidosSemPagamento(supabase, seteDiasAtras, hoje) : Promise.resolve([])),
    carregarCartao(gerencia ? aniversariantesDaSemana(supabase, hoje, fimSemana) : Promise.resolve([])),
    carregarCartao(ehDona ? produtosComEstoqueBaixo(supabase) : Promise.resolve([])),
    carregarCartao(ehDona ? atendidosSemTermo(supabase, somarDias(hoje, -29), hoje) : Promise.resolve([])),
    carregarCartao(gerencia ? pedidosAguardando(supabase) : Promise.resolve([])),
    carregarCartao(ehDona ? carregarContasVencendo(supabase, hoje, 1000) : Promise.resolve([])),
    carregarCartao(gerencia ? carregarAlertasWhatsapp(supabase, agora) : Promise.resolve(sem)),
    carregarCartao(carregarCrmInicio(supabase, colaborador.perfil, hoje)),
    carregarCartao(gerencia ? contarPedidosAtendimento(supabase) : Promise.resolve(0)),
    carregarCartao(ehDona ? previstoDoDia(supabase, hoje) : Promise.resolve(null)),
    carregarCartao(carregarOperacaoMes(supabase, hoje)),
    carregarCartao(carregarDinheiroMes(supabase, colaborador.perfil, hoje)),
  ]);

  const lista = <T,>(c: { ok: true; dados: T[] } | { ok: false }) => (c.ok ? c.dados : []);
  const zap = whatsapp.ok ? whatsapp.dados : sem;
  const itensDia = lista(dia);
  const fin = financeiro.ok ? financeiro.dados : null;

  const alertas = montarAlertas([
    {
      id: "robo-equipe",
      contagem: pedidosEquipe.ok ? pedidosEquipe.dados : 0,
      singular: "pediu atendimento",
      plural: "pediram atendimento",
      href: "/mensagens?aba=respostas",
    },
    {
      id: "whatsapp",
      contagem: gerencia && zap.desconectado ? 1 : 0,
      singular: zap.semChaves ? "Chaves da Z-API não configuradas" : "WhatsApp desconectado",
      plural: zap.semChaves ? "Chaves da Z-API não configuradas" : "WhatsApp desconectado",
      href: ehDona ? "/configuracoes#whatsapp" : "/mensagens",
      semNumero: true,
    },
    {
      id: "falhas",
      contagem: zap.falhas,
      singular: "mensagem com falha",
      plural: "mensagens com falha",
      href: "/mensagens?aba=fila&status=falhou",
    },
    {
      id: "pendentes",
      contagem: lista(pendentes).length,
      singular: "aguardando confirmação",
      plural: "aguardando confirmação",
      href: "/agenda",
    },
    {
      id: "sem-pagamento",
      contagem: lista(semPagamento).length,
      singular: "atendido sem pagamento",
      plural: "atendidos sem pagamento",
      href: "/caixa",
    },
    {
      id: "vencendo",
      contagem: lista(vencendo).length,
      singular: "conta vencendo",
      plural: "contas vencendo",
      href: "/financeiro?aba=painel",
    },
    {
      id: "estoque",
      contagem: lista(estoque).length,
      singular: "produto com estoque baixo",
      plural: "produtos com estoque baixo",
      href: "/produtos",
    },
    {
      id: "sem-termo",
      contagem: lista(semTermo).length,
      singular: "atendido sem termo",
      plural: "atendidos sem termo",
      href: `/clientes/${lista(semTermo)[0]?.clienteId ?? ""}?aba=termos`,
    },
  ]);
  const algumAlertaFalhou = [
    pendentes,
    semPagamento,
    estoque,
    semTermo,
    vencendo,
    whatsapp,
    pedidosEquipe,
  ].some((c) => !c.ok);

  const semanaDados = semana.ok ? semana.dados : [];
  const proximo = proximoAtendimento(itensDia, agora);

  const din = dinheiro.ok ? dinheiro.dados : null;
  const op = operacao.ok ? operacao.dados : null;
  const lucro = fin && din ? fin.mesCentavos - din.gastosMes : null;
  const margem = lucro !== null && fin && fin.mesCentavos > 0 ? Math.round((lucro / fin.mesCentavos) * 1000) / 10 : null;
  const agendadosSemana = semanaDados.reduce((s, d) => s + d.quantidade, 0);
  const estado = dia.ok ? estadoDaAgenda(itensDia, agora) : null;
  const n = (v: number | null | undefined) => (v === null || v === undefined ? null : String(v));

  const tiles: {
    chave: string;
    icone: LucideIcon;
    valor: string | null;
    rotulo: string;
    detalhe?: string;
    href?: string;
    alerta?: boolean;
  }[] = [
    {
      chave: "semana",
      icone: CalendarDays,
      valor: semana.ok ? String(agendadosSemana) : null,
      rotulo: "Agendados na semana",
      href: "/agenda?visao=semana",
    },
    {
      chave: "mes",
      icone: TrendingUp,
      valor: n(op?.agendadosMes),
      rotulo: "Agendados no mês",
      href: "/agenda?visao=mes",
    },
    {
      chave: "clientes",
      icone: UserPlus,
      valor: n(op?.clientesNovasMes),
      rotulo: "Clientes novas no mês",
      href: "/clientes",
    },
    {
      chave: "perdas",
      icone: CalendarX,
      valor: op ? String(op.faltasMes + op.canceladosMes) : null,
      rotulo: "Faltas e cancelamentos no mês",
      detalhe: op ? `${op.faltasMes} faltas · ${op.canceladosMes} cancelamentos` : undefined,
      href: ehDona ? "/financeiro" : undefined,
      alerta: !!op && op.faltasMes + op.canceladosMes > 0,
    },
  ];
  if (gerencia) {
    tiles.push(
      {
        chave: "pedidos",
        icone: Inbox,
        valor: online.ok ? String(online.dados.length) : null,
        rotulo: "Pedidos online aguardando",
        href: "/agenda/pedidos",
      },
      {
        chave: "respostas",
        icone: MessageCircle,
        valor: whatsapp.ok ? String(zap.respostas.length) : null,
        rotulo: "Respostas do WhatsApp para ler",
        href: "/mensagens",
      },
    );
  }
  if (ehDona) {
    tiles.push(
      {
        chave: "previsto",
        icone: Wallet,
        valor: previsto.ok && previsto.dados ? formatarBRL(previsto.dados.valor) : null,
        rotulo: "Previsto para hoje",
        detalhe: "soma dos serviços agendados",
        href: "/financeiro?periodo=hoje",
      },
      {
        chave: "ticket",
        icone: Receipt,
        valor: fin ? (fin.ticketMedioCentavos === null ? "—" : formatarBRL(fin.ticketMedioCentavos)) : null,
        rotulo: "Ticket médio do mês",
        detalhe: fin ? `${fin.atendidosMes} atendidos no mês` : undefined,
      },
      {
        chave: "comissoes",
        icone: HandCoins,
        valor: din ? formatarBRL(din.comissoesMes) : null,
        rotulo: "Comissões do mês",
        href: "/financeiro?aba=comissoes",
      },
    );
  }

  return (
    <div className="flex min-w-0 flex-col gap-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-script text-4xl text-ouro-escuro">
            {saudacaoPorHora(agora)}, {primeiroNome(colaborador.nome)}
          </h1>
          <p className="text-sm text-muted-foreground">O que está acontecendo na clínica hoje.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {gerencia && (
            <Button asChild>
              <Link href="/agenda">Novo agendamento</Link>
            </Button>
          )}
          {ehDona && (
            <Button asChild variant="outline">
              <Link href="/financeiro">Visão geral</Link>
            </Button>
          )}
        </div>
      </div>

      <FaixaAtencao alertas={alertas} falhou={algumAlertaFalhou} />

      {ehDona && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <CartaoDinheiro
            destaque
            icone={Wallet}
            titulo="Faturamento do mês"
            valor={fin ? formatarBRL(fin.mesCentavos) : null}
            detalhe={fin && variacaoTexto(fin.variacaoMes)}
            href="/financeiro"
          />
          <CartaoDinheiro
            icone={Receipt}
            titulo="Gastos do mês"
            valor={din ? formatarBRL(din.gastosMes) : null}
            detalhe={din ? `Contas pagas no mês` : undefined}
            href="/financeiro?aba=pagar"
          />
          <CartaoDinheiro
            icone={TrendingUp}
            titulo="Lucro estimado"
            valor={lucro === null ? null : formatarBRL(lucro)}
            detalhe={margem === null ? "Faturamento − gastos" : `Margem de ${margem.toLocaleString("pt-BR")}%`}
            negativo={lucro !== null && lucro < 0}
          />
          <CartaoDinheiro
            icone={HandCoins}
            titulo="A receber"
            valor={din ? formatarBRL(din.aReceber) : null}
            detalhe={
              din
                ? din.aReceberVencido > 0
                  ? `${formatarBRL(din.aReceberVencido)} vencidos`
                  : "Parcelas e pacotes em aberto"
                : undefined
            }
            href="/financeiro?aba=receber"
          />
        </div>
      )}

      <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <AgendaAgora estado={estado} href="/agenda" />
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-2">
          {tiles.slice(0, 4).map(({ chave, ...t }) => (
            <TileNumero key={chave} {...t} />
          ))}
        </ul>
      </div>
      {tiles.length > 4 && (
        <ul className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          {tiles.slice(4).map(({ chave, ...t }) => (
            <TileNumero key={chave} {...t} />
          ))}
        </ul>
      )}

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        {ehDona && (
          <Quadro id="grafico-fat-t" titulo="Faturamento (R$) — últimos 30 dias" falhou={!fin}>
            {fin && (
              <GraficoBarras
                pontos={fin.serie30}
                formatar={formatarBRL}
                formatarCurto={valorCurto}
                destaque={hoje}
                // Hoje (último) e de 7 em 7 dias para trás: rótulos sem encavalar.
                rotulos={fin.serie30.map((p, i) =>
                  (fin.serie30.length - 1 - i) % 7 === 0 ? `${p.dia.slice(8, 10)}/${p.dia.slice(5, 7)}` : "",
                )}
                titulo="Faturamento por dia"
                descricao={`Faturamento por dia nos últimos 30 dias, total ${formatarBRL(fin.serie30.reduce((s, p) => s + p.valor, 0))}`}
              />
            )}
          </Quadro>
        )}
        <Quadro id="grafico-semana-t" titulo="Atendimentos da semana" falhou={!semana.ok}>
          <GraficoBarras
            pontos={semanaDados.map((d) => ({ dia: d.dia, valor: d.quantidade }))}
            formatar={(n) => `${n} ${n === 1 ? "atendimento" : "atendimentos"}`}
            formatarCurto={(n) => String(n)}
            destaque={hoje}
            rotulos={INICIAIS_SEMANA}
            titulo="Atendimentos por dia da semana"
            descricao={`Atendimentos de segunda a domingo, total ${agendadosSemana}`}
          />
        </Quadro>
      </div>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Quadro id="agenda-hoje-t" titulo="Horários de hoje" falhou={!dia.ok}>
          <AgendaHoje itens={itensDia} proximoId={proximo?.id ?? null} />
        </Quadro>
        {gerencia && (
          <Quadro id="crm-t" titulo="CRM" falhou={!crm.ok}>
            {crm.ok && crm.dados && (
              <BlocoCrm dados={crm.dados} aniversariantes={aniversarios.ok ? aniversarios.dados : null} />
            )}
          </Quadro>
        )}
      </div>
    </div>
  );
}
