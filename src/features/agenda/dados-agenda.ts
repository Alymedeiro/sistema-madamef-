// Tipos que a tela da agenda recebe do servidor e a montagem pura deles a
// partir das linhas do banco (testável sem Supabase). Tudo serializável:
// instantes como ISO string, horas como "HH:mm".

import {
  agruparJornadasPorDia,
  horarioDoBanco,
  type IntervalosPorDia,
} from "@/lib/dominio/intervalos";
import { anamnesePendente } from "@/lib/dominio/anamnese";
import type { Perfil } from "@/lib/dominio/permissoes";
import type { StatusAgendamento } from "@/lib/dominio/status";
import { intervalosOcupados } from "./grade";

export type ProfissionalAgenda = {
  id: string;
  nome: string;
  cor: string;
  servicoIds: string[];
  ativa: boolean;
  /** false: coluna só aparece porque já há atendimentos (inativa ou sem serviço ativo). */
  aceitaAgendamento: boolean;
};

export type ServicoAgenda = {
  id: string;
  nome: string;
  duracaoMin: number;
  precoCentavos: number;
  ativo: boolean;
};

export type AgendamentoAgenda = {
  id: string;
  profissionalId: string;
  clienteId: string;
  clienteNome: string;
  servicoId: string;
  servicoNome: string;
  inicio: string;
  fim: string;
  status: StatusAgendamento;
  observacoes: string | null;
  /** Motivo informado ao cancelar (0025). */
  canceladoMotivo?: string | null;
  valorPrevistoCentavos: number;
  /** Atendido e ainda sem pagamento (só calculado para dona/recepção). */
  semPagamento: boolean;
  /** A última anamnese da cliente tem resposta de alerta (só o indicador, sem as respostas). */
  alertaAnamnese: boolean;
  /** Sem anamnese ou a última tem mais de 12 meses. */
  anamnesePendente: boolean;
  /** Termo de consentimento exigido pelo serviço (versão ativa), se houver. */
  modeloTermoId: string | null;
  /** O serviço exige termo e a cliente ainda não assinou a versão atual. */
  termoPendente: boolean;
  /** Sessão paga por pacote (já paga na venda do pacote). */
  pacoteVendidoId: string | null;
  /** Progresso do pacote usado (sessões já usadas, contando esta se atendida). */
  pacote: { usadas: number; total: number } | null;
};

export type BloqueioAgenda = {
  id: string;
  profissionalId: string;
  inicio: string;
  fim: string;
  motivo: string;
};

/** Pedido online aguardando resposta: ocupa o horário como um bloco 🟡. */
export type PedidoAgenda = {
  id: string;
  profissionalId: string;
  servicoId: string;
  inicio: string;
  fim: string;
  primeiroNome: string;
  avaliacao: boolean;
};

export type DadosAgenda = {
  profissionais: ProfissionalAgenda[];
  servicos: ServicoAgenda[];
  agendamentos: AgendamentoAgenda[];
  /** Jornada de cada profissional por dia da semana ("0".."6"). */
  jornadas: Record<string, IntervalosPorDia>;
  bloqueios: BloqueioAgenda[];
  /** Pedidos online aguardando (não vencidos) da janela exibida. */
  pedidos: PedidoAgenda[];
  horarioFuncionamento: IntervalosPorDia;
};

export type LinhasAgenda = {
  colaboradores: { id: string; nome: string; cor: string; ativo: boolean }[];
  vinculos: { colaborador_id: string; servico_id: string }[];
  servicos: {
    id: string;
    nome: string;
    duracao_min: number;
    preco_centavos: number;
    ativo: boolean;
    modelo_termo_id?: string | null;
  }[];
  jornadas: { colaborador_id: string; dia_semana: number; hora_inicio: string; hora_fim: string }[];
  bloqueios: { id: string; colaborador_id: string; inicio: string; fim: string; motivo: string }[];
  agendamentos: {
    id: string;
    profissional_id: string;
    cliente_id: string;
    servico_id: string;
    inicio: string;
    fim: string;
    status: StatusAgendamento;
    observacoes: string | null;
    cancelado_motivo?: string | null;
    valor_previsto_centavos: number;
    clientes: { nome: string } | null;
    pacote_vendido_id?: string | null;
    pacotes_vendidos?:
      | { sessoes_usadas: number; total_sessoes: number }
      | { sessoes_usadas: number; total_sessoes: number }[]
      | null;
  }[];
  /** pedidos_online_da_agenda (aguardando, não vencidos). */
  pedidos?: {
    id: string;
    profissional_id: string;
    servico_id: string;
    inicio: string;
    fim: string;
    primeiro_nome: string;
    avaliacao: boolean;
  }[];
  horarioFuncionamento: unknown;
  /** Ids de atendidos sem pagamento no período (agendamentos_sem_pagamento_periodo). */
  semPagamento?: string[];
  /** situacao_ficha das clientes do período. */
  situacaoFicha?: { cliente_id: string; ultima_anamnese_em: string | null; tem_alerta: boolean }[];
  /** Ids de atendimentos com termo pendente (agendamentos_com_termo_pendente). */
  termoPendente?: string[];
};

/**
 * Intervalos ocupados do dia por agendamentos e pedidos online aguardando
 * (o pedido segura o horário: o banco recusa um agendamento por cima dele).
 */
export function ocupadosComPedidos(
  agendamentos: readonly Pick<AgendamentoAgenda, "inicio" | "fim" | "status">[],
  pedidos: readonly Pick<PedidoAgenda, "inicio" | "fim">[],
  data: string,
) {
  return intervalosOcupados(
    [
      ...agendamentos.map((a) => ({ inicio: new Date(a.inicio), fim: new Date(a.fim), status: a.status })),
      ...pedidos.map((p) => ({ inicio: new Date(p.inicio), fim: new Date(p.fim) })),
    ],
    data,
  );
}

function progressoDoPacote(
  p: LinhasAgenda["agendamentos"][number]["pacotes_vendidos"],
): { usadas: number; total: number } | null {
  const linha = Array.isArray(p) ? p[0] : p;
  return linha ? { usadas: linha.sessoes_usadas, total: linha.total_sessoes } : null;
}

/**
 * Colunas, por nome: colaboradoras ativas que realizam ao menos um serviço
 * ativo (aceitam agendamento) e também qualquer colaboradora — inativa ou sem
 * serviço ativo — com atendimento não cancelado no período, para que ninguém
 * perca de vista (nem deixe de remarcar/cancelar) o que já está marcado.
 * A profissional logada vê só a própria coluna (o RLS também limita os
 * agendamentos dela).
 */
export function montarDadosAgenda(
  linhas: LinhasAgenda,
  sessao: { perfil: Perfil; colaboradorId: string },
  agora: Date,
): DadosAgenda {
  const servicosAtivos = new Set(linhas.servicos.filter((s) => s.ativo).map((s) => s.id));
  const servicosPorColab = new Map<string, string[]>();
  for (const v of linhas.vinculos) {
    if (!servicosAtivos.has(v.servico_id)) continue;
    servicosPorColab.set(v.colaborador_id, [...(servicosPorColab.get(v.colaborador_id) ?? []), v.servico_id]);
  }

  const comAtendimento = new Set(
    linhas.agendamentos.filter((a) => a.status !== "cancelado").map((a) => a.profissional_id),
  );
  const aceita = (c: { id: string; ativo: boolean }) =>
    c.ativo && (servicosPorColab.get(c.id)?.length ?? 0) > 0;

  const profissionais = linhas.colaboradores
    .filter((c) =>
      sessao.perfil === "profissional"
        ? c.id === sessao.colaboradorId
        : aceita(c) || comAtendimento.has(c.id),
    )
    .map((c) => ({
      id: c.id,
      nome: c.nome,
      cor: c.cor,
      servicoIds: servicosPorColab.get(c.id) ?? [],
      ativa: c.ativo,
      aceitaAgendamento: aceita(c),
    }))
    .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  const visiveis = new Set(profissionais.map((p) => p.id));

  const nomeServico = new Map(linhas.servicos.map((s) => [s.id, s.nome]));
  const semPagamento = new Set(linhas.semPagamento ?? []);
  const termoDoServico = new Map(linhas.servicos.map((s) => [s.id, s.modelo_termo_id ?? null]));
  const termoPendente = new Set(linhas.termoPendente ?? []);
  const situacao = new Map((linhas.situacaoFicha ?? []).map((s) => [s.cliente_id, s]));

  const jornadas: Record<string, IntervalosPorDia> = {};
  for (const p of profissionais) {
    jornadas[p.id] = agruparJornadasPorDia(
      linhas.jornadas
        .filter((j) => j.colaborador_id === p.id)
        .map((j) => ({ diaSemana: j.dia_semana, horaInicio: j.hora_inicio, horaFim: j.hora_fim })),
    );
  }

  return {
    profissionais,
    servicos: linhas.servicos
      .map((s) => ({
        id: s.id,
        nome: s.nome,
        duracaoMin: s.duracao_min,
        precoCentavos: s.preco_centavos,
        ativo: s.ativo,
      }))
      .sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR")),
    agendamentos: linhas.agendamentos
      .filter((a) => visiveis.has(a.profissional_id))
      .map((a) => ({
        id: a.id,
        profissionalId: a.profissional_id,
        clienteId: a.cliente_id,
        clienteNome: a.clientes?.nome ?? "Cliente",
        servicoId: a.servico_id,
        servicoNome: nomeServico.get(a.servico_id) ?? "Serviço",
        inicio: a.inicio,
        fim: a.fim,
        status: a.status,
        observacoes: a.observacoes,
        canceladoMotivo: a.cancelado_motivo ?? null,
        valorPrevistoCentavos: a.valor_previsto_centavos,
        semPagamento: semPagamento.has(a.id),
        alertaAnamnese: situacao.get(a.cliente_id)?.tem_alerta ?? false,
        anamnesePendente: anamnesePendente(
          situacao.get(a.cliente_id)?.ultima_anamnese_em ?? null,
          agora,
        ),
        modeloTermoId: termoDoServico.get(a.servico_id) ?? null,
        termoPendente: termoPendente.has(a.id),
        pacoteVendidoId: a.pacote_vendido_id ?? null,
        pacote: progressoDoPacote(a.pacotes_vendidos),
      })),
    jornadas,
    bloqueios: linhas.bloqueios
      .filter((b) => visiveis.has(b.colaborador_id))
      .map((b) => ({
        id: b.id,
        profissionalId: b.colaborador_id,
        inicio: b.inicio,
        fim: b.fim,
        motivo: b.motivo,
      })),
    pedidos: (linhas.pedidos ?? [])
      .filter((p) => visiveis.has(p.profissional_id))
      .map((p) => ({
        id: p.id,
        profissionalId: p.profissional_id,
        servicoId: p.servico_id,
        inicio: p.inicio,
        fim: p.fim,
        primeiroNome: p.primeiro_nome,
        avaliacao: p.avaliacao,
      })),
    horarioFuncionamento: horarioDoBanco(linhas.horarioFuncionamento),
  };
}
