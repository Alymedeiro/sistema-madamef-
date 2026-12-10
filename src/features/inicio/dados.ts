import "server-only";
import type { Perfil } from "@/lib/dominio/permissoes";
import type { StatusAgendamento } from "@/lib/dominio/status";
import { combinarDataHora, dataNoFuso } from "@/lib/dominio/tempo";
import { carregarContasVencendo, type ContaVencendo } from "@/features/avisos/dados";
import { listarPedidos } from "@/features/pedidos/dados";
import { createClient } from "@/lib/supabase/server";
import {
  atendimentosPorDia,
  periodosDoMes,
  semanaSegDom,
  serieDiaria,
  somarPeriodo,
  ticketMedio,
  variacaoPercentual,
  type PontoDia,
} from "./indicadores";
import { agruparPorHorario, estoqueBaixo, somarDias, type ProdutoEstoque } from "./painel";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type ItemAgenda = {
  id: string;
  inicio: string;
  fim?: string;
  status: StatusAgendamento;
  clienteNome: string;
  servicoNome: string;
  profissionalNome: string;
};

export type ItemSemPagamento = {
  id: string;
  inicio: string;
  /** Dia do atendimento em São Paulo (yyyy-MM-dd). */
  dia: string;
  clienteId: string;
  clienteNome: string;
  servicoNome: string;
  valorPrevistoCentavos: number;
};

export type Aniversariante = {
  id: string;
  nome: string;
  dataNascimento: string | null;
  whatsapp: string | null;
};

const SELECT_AGENDA =
  "id, inicio, fim, status, clientes(nome), servicos(nome), colaboradores!agendamentos_profissional_id_fkey(nome)";

type LinhaAgenda = {
  id: string;
  inicio: string;
  fim?: string;
  status: StatusAgendamento;
  clientes: { nome: string } | null;
  servicos: { nome: string } | null;
  colaboradores: { nome: string } | null;
};

function paraItem(l: LinhaAgenda): ItemAgenda {
  return {
    id: l.id,
    inicio: l.inicio,
    fim: l.fim,
    status: l.status,
    clienteNome: l.clientes?.nome ?? "—",
    servicoNome: l.servicos?.nome ?? "—",
    profissionalNome: l.colaboradores?.nome ?? "—",
  };
}

const proximoDia = (data: string) =>
  new Date(Date.UTC(+data.slice(0, 4), +data.slice(5, 7) - 1, +data.slice(8, 10) + 1))
    .toISOString()
    .slice(0, 10);

function falhou(onde: string, error: { message: string } | null) {
  if (error) throw new Error(`Falha ao carregar ${onde}: ${error.message}`);
}

/** Atendimentos do dia (sem cancelados), por horário. O RLS limita a profissional aos seus. */
export async function atendimentosDoDia(supabase: Supabase, hoje: string): Promise<ItemAgenda[]> {
  const { data, error } = await supabase
    .from("agendamentos")
    .select(SELECT_AGENDA)
    .gte("inicio", combinarDataHora(hoje, "00:00").toISOString())
    .lt("inicio", combinarDataHora(proximoDia(hoje), "00:00").toISOString())
    .neq("status", "cancelado")
    .order("inicio");
  falhou("os atendimentos de hoje", error);
  return agruparPorHorario((data ?? []).map((l) => paraItem(l as unknown as LinhaAgenda)));
}

/** Pendentes de hoje e de amanhã. */
export async function aguardandoConfirmacao(
  supabase: Supabase,
  hoje: string,
  amanha: string,
): Promise<ItemAgenda[]> {
  const { data, error } = await supabase
    .from("agendamentos")
    .select(SELECT_AGENDA)
    .eq("status", "pendente")
    .gte("inicio", combinarDataHora(hoje, "00:00").toISOString())
    .lt("inicio", combinarDataHora(proximoDia(amanha), "00:00").toISOString())
    .order("inicio");
  falhou("as confirmações pendentes", error);
  return agruparPorHorario((data ?? []).map((l) => paraItem(l as unknown as LinhaAgenda)));
}

/**
 * Atendidos de `de` a `ate` (dias de São Paulo) ainda sem pagamento. A RPC só
 * devolve algo para dona/recepção.
 */
export async function atendidosSemPagamento(
  supabase: Supabase,
  de: string,
  ate: string,
): Promise<ItemSemPagamento[]> {
  const { data: ids, error: erroIds } = await supabase.rpc("agendamentos_sem_pagamento_periodo", {
    p_de: de,
    p_ate: ate,
  });
  falhou("os atendimentos sem pagamento", erroIds);
  if (!ids || ids.length === 0) return [];

  const { data, error } = await supabase
    .from("agendamentos")
    .select("id, inicio, cliente_id, valor_previsto_centavos, clientes(nome), servicos(nome)")
    .in("id", ids)
    .order("inicio");
  falhou("os atendimentos sem pagamento", error);
  return (data ?? []).map((a) => ({
    id: a.id,
    inicio: a.inicio,
    dia: dataNoFuso(a.inicio),
    clienteId: a.cliente_id,
    clienteNome: a.clientes?.nome ?? "—",
    servicoNome: a.servicos?.nome ?? "—",
    valorPrevistoCentavos: a.valor_previsto_centavos,
  }));
}

export type ItemSemTermo = {
  id: string;
  inicio: string;
  clienteId: string;
  clienteNome: string;
  servicoNome: string;
};

/** Atendidos de `de` a `ate` (dias de São Paulo) cujo termo não foi assinado. Só a dona recebe linhas. */
export async function atendidosSemTermo(
  supabase: Supabase,
  de: string,
  ate: string,
): Promise<ItemSemTermo[]> {
  const { data: ids, error: erroIds } = await supabase.rpc("atendimentos_sem_termo", {
    p_de: de,
    p_ate: ate,
  });
  falhou("os atendimentos sem termo", erroIds);
  if (!ids || ids.length === 0) return [];

  const { data, error } = await supabase
    .from("agendamentos")
    .select("id, inicio, cliente_id, clientes(nome), servicos(nome)")
    .in("id", ids)
    .order("inicio", { ascending: false });
  falhou("os atendimentos sem termo", error);
  return (data ?? []).map((a) => ({
    id: a.id,
    inicio: a.inicio,
    clienteId: a.cliente_id,
    clienteNome: a.clientes?.nome ?? "—",
    servicoNome: a.servicos?.nome ?? "—",
  }));
}

/**
 * Aniversariantes do período, filtrados no banco (sem limite de linhas) e
 * ordenados pelos dias até o aniversário a partir de `de` (virada de ano).
 */
export async function aniversariantesDaSemana(
  supabase: Supabase,
  de: string,
  ate: string,
): Promise<Aniversariante[]> {
  const { data, error } = await supabase.rpc("aniversariantes_entre", { p_de: de, p_ate: ate });
  falhou("os aniversariantes", error);
  return [...(data ?? [])]
    .sort((a, b) => a.dias - b.dias || a.nome.localeCompare(b.nome, "pt-BR"))
    .map((c) => ({
      id: c.id,
      nome: c.nome,
      dataNascimento: c.data_nascimento,
      whatsapp: c.whatsapp,
    }));
}

export async function produtosComEstoqueBaixo(supabase: Supabase) {
  const { data, error } = await supabase
    .from("produtos")
    .select("id, nome, ativo, estoque_atual, estoque_minimo, unidade")
    .eq("ativo", true);
  falhou("o estoque", error);
  return estoqueBaixo((data ?? []) as (ProdutoEstoque & { unidade: string })[]);
}

export type PedidoAguardando = {
  id: string;
  nome: string;
  servicoNome: string;
  inicio: string;
  expiraEm: string;
};

/** Pedidos online aguardando resposta, mais antigo primeiro (só dona/recepção). */
export async function pedidosAguardando(supabase: Supabase): Promise<PedidoAguardando[]> {
  const pedidos = await listarPedidos(supabase, "aguardando");
  return pedidos.map((p) => ({
    id: p.id,
    nome: p.nome ?? "—",
    servicoNome: p.servicoNome,
    inicio: p.inicio,
    expiraEm: p.expiraEm,
  }));
}

/** Cartão "Contas vencendo" (só dona): as 5 primeiras por vencimento, sem olhar os lidos. */
export async function contasVencendo(supabase: Supabase, hoje: string): Promise<ContaVencendo[]> {
  return carregarContasVencendo(supabase, hoje, 5);
}

export type IndicadoresCrm = {
  retornos: number;
  sumidas: number;
  leadsAbertos: number;
  convertidosMes: number;
};

/** Números do CRM para a dona; qualquer outro perfil recebe null e a RPC nem é chamada. */
export async function carregarIndicadoresCrm(
  supabase: Supabase,
  perfil: Perfil,
): Promise<IndicadoresCrm | null> {
  if (perfil !== "dona") return null;
  const { data, error } = await supabase.rpc("crm_indicadores");
  falhou("os indicadores do CRM", error);
  const l = data?.[0];
  if (!l) throw new Error("Falha ao carregar os indicadores do CRM: sem resposta");
  return {
    retornos: l.retornos,
    sumidas: l.sumidas,
    leadsAbertos: l.leads_abertos,
    convertidosMes: l.convertidos_mes,
  };
}

export type FinanceiroInicio = {
  hojeCentavos: number;
  mesCentavos: number;
  /** Variação % sobre o mesmo período do mês anterior; null sem base. */
  variacaoMes: number | null;
  atendidosMes: number;
  ticketMedioCentavos: number | null;
  serie30: PontoDia[];
};

/**
 * Faturamento do painel (só dona; qualquer outro perfil recebe null e nada é consultado).
 * Mesma fonte do Financeiro: `fluxo_caixa` por dia (entradas pela regra de `entradas_financeiro`).
 */
export async function carregarFinanceiroInicio(
  supabase: Supabase,
  perfil: Perfil,
  hoje: string,
): Promise<FinanceiroInicio | null> {
  if (perfil !== "dona") return null;
  const { inicioMes, inicioMesAnterior, fimMesAnterior } = periodosDoMes(hoje);
  const inicio30 = somarDias(hoje, -29);
  const de = inicio30 < inicioMesAnterior ? inicio30 : inicioMesAnterior;

  const [fluxo, atendidos] = await Promise.all([
    supabase.rpc("fluxo_caixa", { p_de: de, p_ate: hoje, p_agrupar: "dia" }),
    supabase
      .from("agendamentos")
      .select("id", { count: "exact", head: true })
      .eq("status", "atendido")
      .gte("inicio", combinarDataHora(inicioMes, "00:00").toISOString())
      .lt("inicio", combinarDataHora(proximoDia(hoje), "00:00").toISOString()),
  ]);
  falhou("o faturamento", fluxo.error);
  falhou("os atendimentos do mês", atendidos.error);

  const linhas: PontoDia[] = (fluxo.data ?? []).map((l) => ({
    dia: String(l.periodo).slice(0, 10),
    valor: Number(l.entradas ?? 0) || 0,
  }));
  const mes = somarPeriodo(linhas, inicioMes, hoje);
  const anterior = somarPeriodo(linhas, inicioMesAnterior, fimMesAnterior);
  const qtd = atendidos.count ?? 0;
  return {
    hojeCentavos: somarPeriodo(linhas, hoje, hoje),
    mesCentavos: mes,
    variacaoMes: variacaoPercentual(mes, anterior),
    atendidosMes: qtd,
    ticketMedioCentavos: ticketMedio(mes, qtd),
    serie30: serieDiaria(linhas, inicio30, hoje),
  };
}

export type SemanaAtendimentos = { dia: string; quantidade: number }[];

/** Atendimentos não cancelados de segunda a domingo da semana de `hoje` (o RLS limita a profissional aos seus). */
export async function atendimentosDaSemana(supabase: Supabase, hoje: string): Promise<SemanaAtendimentos> {
  const dias = semanaSegDom(hoje);
  const { data, error } = await supabase
    .from("agendamentos")
    .select("inicio")
    .gte("inicio", combinarDataHora(dias[0], "00:00").toISOString())
    .lt("inicio", combinarDataHora(proximoDia(dias[6]), "00:00").toISOString())
    .neq("status", "cancelado");
  falhou("os atendimentos da semana", error);
  const qtds = atendimentosPorDia((data ?? []).map((a) => a.inicio), dias);
  return dias.map((dia, i) => ({ dia, quantidade: qtds[i] }));
}

export type IndicadoresCrmPainel = {
  retornos: number;
  sumidas: number;
  leadsAbertos: number;
  /** Só a dona vê; null para a recepção. */
  convertidosMes: number | null;
};

/** CRM do painel: dona (4 números) e recepção (3, sem convertidos); profissional recebe null sem consulta. */
export async function carregarCrmInicio(
  supabase: Supabase,
  perfil: Perfil,
  hoje: string,
): Promise<IndicadoresCrmPainel | null> {
  if (perfil === "dona") return carregarIndicadoresCrm(supabase, perfil);
  if (perfil !== "recepcao") return null;
  const [retornos, sumidas, leads] = await Promise.all([
    supabase.rpc("crm_retornos", { p_ate: somarDias(hoje, 7) }),
    supabase.rpc("crm_sumidas"),
    supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .in("etapa", ["novo", "em_conversa", "orcamento_enviado"]),
  ]);
  falhou("os retornos", retornos.error);
  falhou("as clientes sumidas", sumidas.error);
  falhou("os leads", leads.error);
  return {
    retornos: retornos.data?.length ?? 0,
    sumidas: sumidas.data?.length ?? 0,
    leadsAbertos: leads.count ?? 0,
    convertidosMes: null,
  };
}

export type OperacaoMes = {
  agendadosMes: number;
  faltasMes: number;
  canceladosMes: number;
  clientesNovasMes: number;
};

/**
 * Números da operação no mês de `hoje` (todos os perfis; o RLS limita a
 * profissional ao que é dela): agendados (sem cancelados), faltas,
 * cancelamentos e clientes novas.
 */
export async function carregarOperacaoMes(supabase: Supabase, hoje: string): Promise<OperacaoMes> {
  const { inicioMes } = periodosDoMes(hoje);
  const de = combinarDataHora(inicioMes, "00:00").toISOString();
  const ate = combinarDataHora(proximoDia(hoje), "00:00").toISOString();
  const [ags, clientes] = await Promise.all([
    supabase.from("agendamentos").select("status").gte("inicio", de).lt("inicio", ate).limit(10000),
    supabase
      .from("clientes")
      .select("id", { count: "exact", head: true })
      .gte("criado_em", de)
      .lt("criado_em", ate),
  ]);
  falhou("os agendamentos do mês", ags.error);
  falhou("as clientes novas", clientes.error);
  const st = (ags.data ?? []).map((a) => a.status as StatusAgendamento);
  return {
    agendadosMes: st.filter((x) => x !== "cancelado").length,
    faltasMes: st.filter((x) => x === "faltou").length,
    canceladosMes: st.filter((x) => x === "cancelado").length,
    clientesNovasMes: clientes.count ?? 0,
  };
}

export type DinheiroMes = {
  gastosMes: number;
  /** Total em aberto a receber (todas as datas) e quanto disso já venceu. */
  aReceber: number;
  aReceberVencido: number;
  comissoesMes: number;
};

/** Gastos do mês, a receber em aberto e comissões do mês. Só a dona (as RPCs recusam os outros). */
export async function carregarDinheiroMes(
  supabase: Supabase,
  perfil: Perfil,
  hoje: string,
): Promise<DinheiroMes | null> {
  if (perfil !== "dona") return null;
  const { inicioMes } = periodosDoMes(hoje);
  const [mes, tudo, comissoes] = await Promise.all([
    supabase.rpc("resumo_financeiro", { p_de: inicioMes, p_ate: hoje }),
    supabase.rpc("resumo_financeiro", { p_de: "2000-01-01", p_ate: somarDias(hoje, 3650) }),
    supabase.from("comissoes").select("valor_centavos").eq("competencia", inicioMes).neq("status", "cancelada"),
  ]);
  falhou("os gastos do mês", mes.error);
  falhou("as contas a receber", tudo.error);
  falhou("as comissões do mês", comissoes.error);
  const n = (v: unknown) => Number(v ?? 0) || 0;
  const linha = (d: unknown) => ((Array.isArray(d) ? d[0] : d) ?? {}) as Record<string, unknown>;
  const m = linha(mes.data);
  const t = linha(tudo.data);
  return {
    gastosMes: n(m.pago),
    aReceber: n(t.a_receber),
    aReceberVencido: n(t.a_receber_vencido),
    comissoesMes: (comissoes.data ?? []).reduce((s, c) => s + n(c.valor_centavos), 0),
  };
}
