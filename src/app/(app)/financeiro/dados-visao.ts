import "server-only";
import { limitesDoDia } from "@/features/agenda/contexto";
import { produtosComEstoqueBaixo } from "@/features/inicio/dados";
import type { LinhaFluxo } from "@/app/(app)/financeiro/dados-fluxo";
import { agrupamento } from "@/lib/dominio/financeiro";
import type { StatusAgendamento } from "@/lib/dominio/status";
import {
  resumirAgendamentos,
  type LinhaAgendamentoVisao,
  type ResumoAgendamentos,
} from "@/lib/dominio/visao-geral";
import type { createClient } from "@/lib/supabase/server";

type Supabase = Awaited<ReturnType<typeof createClient>>;

export type ProfissionalVisao = {
  id: string;
  nome: string;
  cor: string;
  agendados: number;
  atendidos: number;
  valorAtendido: number;
  comissao: number;
};

export type VisaoGeral = {
  /** null = esse bloco não carregou (os outros aparecem). */
  agendamentos: ResumoAgendamentos | null;
  profissionais: ProfissionalVisao[] | null;
  profissionaisAtivos: number | null;
  fluxo: { linhas: LinhaFluxo[]; agrupar: "dia" | "mes" } | null;
  operacao: {
    anamneses: number | null;
    termos: number | null;
    clientesNovas: number | null;
    comprasProdutos: number | null;
  };
  estoqueBaixo: { id: string; nome: string; estoqueAtual: number; estoqueMinimo: number; unidade: string }[] | null;
};

async function seguro<T>(p: PromiseLike<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    console.error("visão geral:", e instanceof Error ? e.message : e);
    return null;
  }
}

function falhou(o: string, error: { message: string } | null) {
  if (error) throw new Error(`Falha ao carregar ${o}: ${error.message}`);
}

async function contar(
  supabase: Supabase,
  tabela: "anamneses" | "termos_assinados" | "clientes",
  coluna: string,
  ini: string,
  fim: string,
): Promise<number> {
  const { count, error } = await supabase
    .from(tabela)
    .select("id", { count: "exact", head: true })
    .gte(coluna, ini)
    .lt(coluna, fim);
  falhou(tabela, error);
  return count ?? 0;
}

const num = (v: unknown) => Number(v ?? 0) || 0;

/** Tudo da Visão geral no período [de, ate] (dias de São Paulo). Só a dona. */
export async function carregarVisaoGeral(
  supabase: Supabase,
  de: string,
  ate: string,
  agora: Date = new Date(),
): Promise<VisaoGeral> {
  const ini = limitesDoDia(de).inicio.toISOString();
  const fim = limitesDoDia(ate).fim.toISOString();
  const agrupar = agrupamento(de, ate);

  const [ags, colabs, comissoes, fluxo, anamneses, termos, clientes, compras, estoque] =
    await Promise.all([
      seguro(
        supabase
          .from("agendamentos")
          .select("id, inicio, fim, status, valor_previsto_centavos, profissional_id, cancelado_motivo, servicos(nome)")
          .gte("inicio", ini)
          .lt("inicio", fim)
          .limit(10000)
          .then(({ data, error }) => {
            falhou("os agendamentos", error);
            return (data ?? []) as unknown as {
              id: string;
              inicio: string;
              fim: string;
              status: StatusAgendamento;
              valor_previsto_centavos: number;
              profissional_id: string;
              cancelado_motivo: string | null;
              servicos: { nome: string } | null;
            }[];
          }),
      ),
      seguro(
        supabase
          .from("colaboradores")
          .select("id, nome, cor, ativo")
          .then(({ data, error }) => {
            falhou("a equipe", error);
            return data ?? [];
          }),
      ),
      seguro(
        supabase
          .from("comissoes")
          .select("profissional_id, valor_centavos, status, agendamentos!inner(inicio)")
          .neq("status", "cancelada")
          .gte("agendamentos.inicio", ini)
          .lt("agendamentos.inicio", fim)
          .limit(10000)
          .then(({ data, error }) => {
            falhou("as comissões", error);
            return (data ?? []) as unknown as { profissional_id: string; valor_centavos: number }[];
          }),
      ),
      seguro(
        supabase.rpc("fluxo_caixa", { p_de: de, p_ate: ate, p_agrupar: agrupar }).then(({ data, error }) => {
          falhou("o fluxo de caixa", error);
          return (data ?? []) as { periodo: string; entradas: number | string; saidas: number | string }[];
        }),
      ),
      seguro(contar(supabase, "anamneses", "preenchida_em", ini, fim)),
      seguro(contar(supabase, "termos_assinados", "assinado_em", ini, fim)),
      seguro(contar(supabase, "clientes", "criado_em", ini, fim)),
      seguro(
        supabase
          .from("contas_pagar")
          .select("valor_centavos")
          .eq("status", "paga")
          .eq("categoria", "produto")
          .gte("pago_em", de)
          .lte("pago_em", ate)
          .then(({ data, error }) => {
            falhou("as compras de produtos", error);
            return (data ?? []).reduce((t, c) => t + num(c.valor_centavos), 0);
          }),
      ),
      seguro(produtosComEstoqueBaixo(supabase)),
    ]);

  const agendamentos = ags
    ? resumirAgendamentos(
        ags.map(
          (a): LinhaAgendamentoVisao => ({
            id: a.id,
            inicio: a.inicio,
            fim: a.fim,
            status: a.status,
            valorCentavos: a.valor_previsto_centavos,
            profissionalId: a.profissional_id,
            servicoNome: a.servicos?.nome ?? "Serviço",
            canceladoMotivo: a.cancelado_motivo,
          }),
        ),
        de,
        ate,
        agora,
      )
    : null;

  let profissionais: ProfissionalVisao[] | null = null;
  if (agendamentos && colabs) {
    const comissaoPor = new Map<string, number>();
    for (const c of comissoes ?? []) {
      comissaoPor.set(c.profissional_id, (comissaoPor.get(c.profissional_id) ?? 0) + num(c.valor_centavos));
    }
    profissionais = colabs
      .map((c) => {
        const p = agendamentos.porProfissional.get(c.id);
        return {
          id: c.id,
          nome: c.nome,
          cor: c.cor,
          agendados: p?.agendados ?? 0,
          atendidos: p?.atendidos ?? 0,
          valorAtendido: p?.valorAtendido ?? 0,
          comissao: comissaoPor.get(c.id) ?? 0,
        };
      })
      .filter((p) => p.agendados > 0 || p.comissao > 0)
      .sort((a, b) => b.valorAtendido - a.valorAtendido || b.agendados - a.agendados);
  }

  let linhasFluxo: LinhaFluxo[] | null = null;
  if (fluxo) {
    let acumulado = 0;
    linhasFluxo = fluxo.map((f) => {
      const entradas = num(f.entradas);
      const saidas = num(f.saidas);
      acumulado += entradas - saidas;
      return { periodo: String(f.periodo), entradas, saidas, saldo: entradas - saidas, acumulado };
    });
  }

  return {
    agendamentos,
    profissionais,
    profissionaisAtivos: colabs ? colabs.filter((c) => c.ativo).length : null,
    fluxo: linhasFluxo ? { linhas: linhasFluxo, agrupar } : null,
    operacao: {
      anamneses,
      termos,
      clientesNovas: clientes,
      comprasProdutos: compras,
    },
    estoqueBaixo: estoque
      ? estoque.map((p) => ({
          id: p.id,
          nome: p.nome,
          estoqueAtual: Number(p.estoque_atual),
          estoqueMinimo: Number(p.estoque_minimo),
          unidade: p.unidade,
        }))
      : null,
  };
}

/** Agendamentos de hoje (sem cancelados) e o valor previsto: para o Início. */
export async function previstoDoDia(supabase: Supabase, hoje: string): Promise<{ qtd: number; valor: number }> {
  const { inicio, fim } = limitesDoDia(hoje);
  const { data, error } = await supabase
    .from("agendamentos")
    .select("valor_previsto_centavos")
    .gte("inicio", inicio.toISOString())
    .lt("inicio", fim.toISOString())
    .neq("status", "cancelado");
  falhou("o previsto de hoje", error);
  return {
    qtd: data?.length ?? 0,
    valor: (data ?? []).reduce((t, a) => t + num(a.valor_previsto_centavos), 0),
  };
}
