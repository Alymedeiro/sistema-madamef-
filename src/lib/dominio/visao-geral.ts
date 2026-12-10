// Visão geral do Financeiro (dona): números de agendamentos e valores do
// período, a partir do valor previsto de cada agendamento. Puro, sem banco.

import type { StatusAgendamento } from "./status";
import { dataNoFuso } from "./tempo";

export type LinhaAgendamentoVisao = {
  id: string;
  inicio: string;
  fim: string;
  status: StatusAgendamento;
  valorCentavos: number;
  profissionalId: string;
  servicoNome: string;
  canceladoMotivo?: string | null;
};

export type QtdValor = { qtd: number; valor: number };

export type ResumoAgendamentos = {
  /** Todos menos cancelados. */
  agendados: QtdValor;
  atendidos: QtdValor;
  /** Pendentes e confirmados (ainda vão acontecer ou estão acontecendo). */
  aRealizar: QtdValor;
  /** Faltas e cancelamentos: o que deixou de entrar. */
  perdidos: QtdValor;
  faltas: QtdValor;
  cancelados: QtdValor;
  /** % de faltas + cancelamentos sobre tudo o que foi marcado no período. */
  taxaPerdidos: number;
  /** Cancelamentos por motivo (sem motivo: "Sem motivo informado"). */
  motivos: { motivo: string; qtd: number }[];
  /** Valor médio dos atendidos (0 sem atendidos). */
  ticketMedio: number;
  /** Um ponto por dia (até 62 dias) ou por mês: quantidade de agendados. */
  serie: { chave: string; rotulo: string; valor: number }[];
  agrupadoPor: "dia" | "mes";
  servicos: { nome: string; qtd: number; valor: number }[];
  porProfissional: Map<string, { agendados: number; atendidos: number; valorAtendido: number }>;
  /** Profissionais com atendimento acontecendo agora. */
  atendendoAgora: number;
};

const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
const DIA_MS = 86_400_000;

function somarDias(data: string, dias: number): string {
  const [a, m, d] = data.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10);
}

function diasEntre(de: string, ate: string): number {
  return (Date.parse(`${ate}T00:00:00Z`) - Date.parse(`${de}T00:00:00Z`)) / DIA_MS;
}

const soma = (q: QtdValor, valor: number) => {
  q.qtd += 1;
  q.valor += valor;
};

/**
 * Agrega os agendamentos do período [de, ate] (dias de São Paulo). Cancelados
 * só contam em "perdidos". `agora` decide quem está atendendo neste momento.
 */
export function resumirAgendamentos(
  linhas: LinhaAgendamentoVisao[],
  de: string,
  ate: string,
  agora: Date,
): ResumoAgendamentos {
  const agendados = { qtd: 0, valor: 0 };
  const atendidos = { qtd: 0, valor: 0 };
  const aRealizar = { qtd: 0, valor: 0 };
  const perdidos = { qtd: 0, valor: 0 };
  const faltas = { qtd: 0, valor: 0 };
  const cancelados = { qtd: 0, valor: 0 };
  const motivos = new Map<string, number>();
  const agrupadoPor: "dia" | "mes" = diasEntre(de, ate) + 1 > 62 ? "mes" : "dia";
  const contagem = new Map<string, number>();
  const servicos = new Map<string, { nome: string; qtd: number; valor: number }>();
  const porProfissional = new Map<string, { agendados: number; atendidos: number; valorAtendido: number }>();
  const atendendo = new Set<string>();

  for (const l of linhas) {
    const valor = Math.max(0, l.valorCentavos || 0);
    if (l.status === "cancelado" || l.status === "faltou") soma(perdidos, valor);
    if (l.status === "faltou") soma(faltas, valor);
    if (l.status === "cancelado") {
      soma(cancelados, valor);
      const m = l.canceladoMotivo?.trim() || "Sem motivo informado";
      motivos.set(m, (motivos.get(m) ?? 0) + 1);
      continue;
    }

    soma(agendados, valor);
    if (l.status === "atendido") soma(atendidos, valor);
    if (l.status === "pendente" || l.status === "confirmado") soma(aRealizar, valor);

    const dia = dataNoFuso(l.inicio);
    const chave = agrupadoPor === "dia" ? dia : `${dia.slice(0, 7)}-01`;
    contagem.set(chave, (contagem.get(chave) ?? 0) + 1);

    if (l.status !== "faltou") {
      const s = servicos.get(l.servicoNome) ?? { nome: l.servicoNome, qtd: 0, valor: 0 };
      s.qtd += 1;
      s.valor += valor;
      servicos.set(l.servicoNome, s);
    }

    const p = porProfissional.get(l.profissionalId) ?? { agendados: 0, atendidos: 0, valorAtendido: 0 };
    p.agendados += 1;
    if (l.status === "atendido") {
      p.atendidos += 1;
      p.valorAtendido += valor;
    }
    porProfissional.set(l.profissionalId, p);

    const ini = Date.parse(l.inicio);
    const fim = Date.parse(l.fim);
    if (l.status !== "faltou" && ini <= agora.getTime() && agora.getTime() < fim) {
      atendendo.add(l.profissionalId);
    }
  }

  const serie: ResumoAgendamentos["serie"] = [];
  if (agrupadoPor === "dia") {
    for (let d = de; d <= ate; d = somarDias(d, 1)) {
      serie.push({ chave: d, rotulo: `${d.slice(8, 10)}/${d.slice(5, 7)}`, valor: contagem.get(d) ?? 0 });
    }
  } else {
    let [a, m] = de.split("-").map(Number);
    const fim = ate.slice(0, 7);
    for (let i = 0; i < 240; i++) {
      const chave = `${a}-${String(m).padStart(2, "0")}-01`;
      if (chave.slice(0, 7) > fim) break;
      serie.push({ chave, rotulo: `${MESES[m - 1]}/${String(a).slice(2)}`, valor: contagem.get(chave) ?? 0 });
      m += 1;
      if (m > 12) {
        m = 1;
        a += 1;
      }
    }
  }

  return {
    agendados,
    atendidos,
    aRealizar,
    perdidos,
    faltas,
    cancelados,
    taxaPerdidos:
      agendados.qtd + cancelados.qtd > 0
        ? Math.round((perdidos.qtd / (agendados.qtd + cancelados.qtd)) * 1000) / 10
        : 0,
    motivos: [...motivos.entries()]
      .map(([motivo, qtd]) => ({ motivo, qtd }))
      .sort((x, y) => y.qtd - x.qtd),
    ticketMedio: atendidos.qtd > 0 ? Math.round(atendidos.valor / atendidos.qtd) : 0,
    serie,
    agrupadoPor,
    servicos: [...servicos.values()].sort((x, y) => y.qtd - x.qtd || y.valor - x.valor),
    porProfissional,
    atendendoAgora: atendendo.size,
  };
}

/** Primeiro dia do mês, `meses` meses antes do mês de `hoje` (0 = este mês). */
export function inicioDoMesAnterior(hoje: string, meses: number): string {
  const [a, m] = hoje.split("-").map(Number);
  const idx = a * 12 + (m - 1) - meses;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}-01`;
}
