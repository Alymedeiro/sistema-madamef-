"use server";

import { revalidatePath } from "next/cache";
import { transicaoPermitida, type StatusAgendamento } from "@/lib/dominio/status";
import { dataNoFuso, horaNoFuso } from "@/lib/dominio/tempo";
import { mensagemErroBanco } from "@/lib/erros-db";
import { ERRO_INESPERADO, type Resultado } from "@/lib/resultado";
import { bloqueioSchema } from "@/app/(app)/equipe/schemas";
import { exigirPerfil } from "@/lib/sessao";
import { createClient } from "@/lib/supabase/server";
import { aprovarProposta, carregarExistente, MSG, STATUS_FINAIS } from "./regras";
import type { ResultadoAgendamento, ResultadoStatus } from "./resultado";
import {
  agendamentoSchema,
  alteracaoStatusSchema,
  remarcacaoSchema,
  type AgendamentoInput,
} from "./schemas";

// exigirPerfil redireciona lançando; por isso fica fora dos try/catch.

const erro = (mensagem: string) => ({ ok: false as const, erro: mensagem });

/** Com vários serviços, diz em qual deles a regra falhou (1 = o primeiro). */
function rotularFalha<T extends Exclude<ResultadoAgendamento, { ok: true }>>(r: T, ordem: number): T {
  if (ordem === 0 || !("erro" in r)) return r;
  return { ...r, erro: `${ordem}º serviço: ${r.erro}` };
}

/** Cria (sem id) ou edita (com id) um agendamento. Só dona e recepção. */
export async function salvarAgendamento(dados: AgendamentoInput): Promise<ResultadoAgendamento> {
  await exigirPerfil("dona", "recepcao");

  const parsed = agendamentoSchema.safeParse(dados);
  if (!parsed.success) return erro(parsed.error.issues[0].message);
  const d = parsed.data;

  try {
    const supabase = await createClient();

    const existente = d.id ? await carregarExistente(supabase, d.id) : null;
    if (d.id && !existente) return erro(MSG.naoEncontrado);
    if (existente && STATUS_FINAIS.includes(existente.status)) return erro(MSG.finalizado);

    if (existente && d.servicosExtras.length > 0) {
      return erro("Para adicionar serviços, crie um novo agendamento.");
    }

    const aprovado = await aprovarProposta(supabase, {
      id: d.id,
      profissionalId: d.profissionalId,
      servicoId: d.servicoId,
      data: d.data,
      hora: d.hora,
      forcarForaJornada: d.forcarForaJornada,
      forcarEncaixe: d.forcarEncaixe || !!existente?.encaixe,
      duracaoMin: d.duracaoMin,
    });
    if (!aprovado.ok) return rotularFalha(aprovado, d.servicosExtras.length > 0 ? 1 : 0);

    // Serviços extras: cada um começa quando o anterior termina (mesma cliente e
    // profissional) e passa pelas mesmas regras. Sem pacote: o pacote vale só
    // para o primeiro serviço.
    const extras: {
      servico_id: string;
      inicio: string;
      fim: string;
      valor_previsto_centavos: number;
      encaixe?: boolean;
    }[] = [];
    let fimAnterior = aprovado.fim;
    for (const [i, servicoId] of d.servicosExtras.entries()) {
      const ok = await aprovarProposta(supabase, {
        profissionalId: d.profissionalId,
        servicoId,
        data: dataNoFuso(fimAnterior),
        hora: horaNoFuso(fimAnterior),
        forcarForaJornada: d.forcarForaJornada,
        forcarEncaixe: d.forcarEncaixe,
      });
      if (!ok.ok) return rotularFalha(ok, i + 2);
      extras.push({
        servico_id: servicoId,
        inicio: ok.inicio.toISOString(),
        fim: ok.fim.toISOString(),
        valor_previsto_centavos: ok.precoCentavos,
        ...(ok.encaixe ? { encaixe: true } : {}),
      });
      fimAnterior = ok.fim;
    }

    const base = {
      cliente_id: d.clienteId,
      profissional_id: d.profissionalId,
      observacoes: d.observacoes,
    };
    const linha = {
      ...base,
      servico_id: d.servicoId,
      inicio: aprovado.inicio.toISOString(),
      fim: aprovado.fim.toISOString(),
      // Só grava quando informado: remarcar pelo formulário não desfaz o vínculo.
      ...(d.pacoteVendidoId !== undefined ? { pacote_vendido_id: d.pacoteVendidoId } : {}),
      // Encaixe forçado; um encaixe remarcado para horário livre deixa de ser.
      ...(aprovado.encaixe || existente?.encaixe ? { encaixe: aprovado.encaixe } : {}),
    };

    let id: string;
    if (existente) {
      // Troca de serviço atualiza o valor previsto; senão, mantém o combinado.
      const mudouServico = existente.servico_id !== d.servicoId;
      const { data, error } = await supabase
        .from("agendamentos")
        .update(mudouServico ? { ...linha, valor_previsto_centavos: aprovado.precoCentavos } : linha)
        .eq("id", existente.id)
        .select("id");
      if (error) return erro(mensagemErroBanco(error));
      if (!data?.length) return erro(MSG.naoEncontrado);
      id = existente.id;
    } else {
      const primeira = { ...linha, valor_previsto_centavos: aprovado.precoCentavos };
      if (extras.length === 0) {
        const { data, error } = await supabase
          .from("agendamentos")
          .insert(primeira)
          .select("id")
          .single();
        if (error || !data) return erro(error ? mensagemErroBanco(error) : ERRO_INESPERADO);
        id = data.id;
      } else {
        // Um único insert: ou entram todos os serviços, ou nenhum (ex.: 23P01).
        const { data, error } = await supabase
          .from("agendamentos")
          .insert([primeira, ...extras.map((x) => ({ ...base, ...x }))])
          .select("id");
        if (error || !data?.length) {
          return erro(error ? mensagemErroBanco(error) : ERRO_INESPERADO);
        }
        id = data[0].id;
      }
    }

    revalidatePath("/agenda");
    return { ok: true, id };
  } catch {
    return erro(ERRO_INESPERADO);
  }
}

/** Duração gravada (minutos); inválida → undefined (vale a do serviço). */
function duracaoAtual(a: { inicio?: string; fim?: string }): number | undefined {
  if (!a.inicio || !a.fim) return undefined;
  const min = Math.round((new Date(a.fim).getTime() - new Date(a.inicio).getTime()) / 60_000);
  return Number.isFinite(min) && min > 0 ? min : undefined;
}

/** Move um agendamento (usado pelo arrastar). Mantém cliente, serviço e valor previsto. */
export async function remarcarAgendamento(
  id: string,
  profissionalId: string,
  data: string,
  hora: string,
  forcarForaJornada?: boolean,
  forcarEncaixe?: boolean,
): Promise<ResultadoAgendamento> {
  await exigirPerfil("dona", "recepcao");

  const parsed = remarcacaoSchema.safeParse({
    id,
    profissionalId,
    data,
    hora,
    forcarForaJornada,
    forcarEncaixe,
  });
  if (!parsed.success) return erro(parsed.error.issues[0].message);
  const d = parsed.data;

  try {
    const supabase = await createClient();
    const existente = await carregarExistente(supabase, d.id);
    if (!existente) return erro(MSG.naoEncontrado);
    if (STATUS_FINAIS.includes(existente.status)) return erro(MSG.finalizado);

    const aprovado = await aprovarProposta(supabase, {
      id: d.id,
      profissionalId: d.profissionalId,
      servicoId: existente.servico_id,
      data: d.data,
      hora: d.hora,
      forcarForaJornada: d.forcarForaJornada,
      forcarEncaixe: d.forcarEncaixe || !!existente.encaixe,
      // Arrastar mantém a duração do atendimento (inclusive a de encaixe).
      duracaoMin: duracaoAtual(existente),
    });
    if (!aprovado.ok) return aprovado;

    const { data: linhas, error } = await supabase
      .from("agendamentos")
      .update({
        profissional_id: d.profissionalId,
        inicio: aprovado.inicio.toISOString(),
        fim: aprovado.fim.toISOString(),
        ...(aprovado.encaixe || existente.encaixe ? { encaixe: aprovado.encaixe } : {}),
      })
      .eq("id", d.id)
      .select("id");
    if (error) return erro(mensagemErroBanco(error));
    if (!linhas?.length) return erro(MSG.naoEncontrado);

    revalidatePath("/agenda");
    return { ok: true, id: d.id };
  } catch {
    return erro(ERRO_INESPERADO);
  }
}

/**
 * Muda o status conferindo a transição com o perfil da sessão. A gravação é
 * otimista (`status = de`): se outra pessoa mudou antes, nada é gravado.
 */
export async function alterarStatus(
  id: string,
  para: StatusAgendamento,
  motivo?: string,
): Promise<ResultadoStatus> {
  const { colaborador } = await exigirPerfil("dona", "recepcao", "profissional");

  const parsed = alteracaoStatusSchema.safeParse({ id, para, motivo });
  if (!parsed.success) return erro(parsed.error.issues[0].message);
  const d = parsed.data;

  try {
    const supabase = await createClient();
    const { data: atual, error: erroLeitura } = await supabase
      .from("agendamentos")
      .select("id, status, profissional_id, pacote_vendido_id")
      .eq("id", d.id)
      .maybeSingle();
    if (erroLeitura) return erro(mensagemErroBanco(erroLeitura));
    if (!atual) return erro(MSG.naoEncontrado);

    if (colaborador.perfil === "profissional" && atual.profissional_id !== colaborador.id) {
      return erro("Você não tem permissão para esta ação.");
    }
    if (!transicaoPermitida(atual.status, d.para, colaborador.perfil)) {
      return erro("Esta mudança de status não é permitida.");
    }

    const { data: linhas, error } = await supabase
      .from("agendamentos")
      .update(
        d.para === "cancelado"
          ? { status: d.para, cancelado_motivo: d.motivo ?? null }
          : { status: d.para },
      )
      .eq("id", d.id)
      .eq("status", atual.status)
      .select("id");
    if (error) return erro(mensagemErroBanco(error));
    if (!linhas?.length) {
      return erro("Este atendimento foi alterado por outra pessoa. Atualize a agenda.");
    }

    // O aviso de termo é informativo: se a consulta falhar, o status já gravado fica.
    let termoPendente = false;
    if (d.para === "atendido") {
      try {
        const { data: pendentes, error: erroTermo } = await supabase.rpc(
          "agendamentos_com_termo_pendente",
          { p_ids: [d.id] },
        );
        termoPendente = !erroTermo && (pendentes ?? []).includes(d.id);
      } catch {
        termoPendente = false;
      }
    }

    revalidatePath("/agenda");
    return {
      ok: true,
      // Sessão de pacote já foi paga na venda do pacote.
      abrirPagamento:
        d.para === "atendido" && colaborador.perfil !== "profissional" && !atual.pacote_vendido_id,
      termoPendente,
    };
  } catch {
    return erro(ERRO_INESPERADO);
  }
}

const ID_BLOQUEIO = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Cria (sem id) ou edita (com id) um bloqueio direto da agenda. Só a dona (o
 * RLS também barra). `inicio`/`fim` vêm de <input type="datetime-local">
 * (yyyy-MM-ddTHH:mm, horário de São Paulo).
 */
export async function salvarBloqueioAgenda(dados: {
  id?: string;
  profissionalId: string;
  inicio: string;
  fim: string;
  motivo: string;
}): Promise<Resultado> {
  await exigirPerfil("dona");
  if (dados.id !== undefined && !ID_BLOQUEIO.test(dados.id)) return erro("Bloqueio inválido.");
  if (!ID_BLOQUEIO.test(dados.profissionalId)) return erro("Escolha a profissional.");
  const parsed = bloqueioSchema.safeParse({
    inicio: dados.inicio,
    fim: dados.fim,
    motivo: dados.motivo,
  });
  if (!parsed.success) return erro(parsed.error.issues[0].message);

  try {
    const supabase = await createClient();
    const linha = { colaborador_id: dados.profissionalId, ...parsed.data };
    const { data, error } = dados.id
      ? await supabase.from("bloqueios_agenda").update(linha).eq("id", dados.id).select("id")
      : await supabase.from("bloqueios_agenda").insert(linha).select("id");
    if (error) return erro(mensagemErroBanco(error));
    if (!data?.length) return erro("Bloqueio não encontrado.");
  } catch {
    return erro(ERRO_INESPERADO);
  }
  revalidatePath("/agenda");
  revalidatePath(`/equipe/${dados.profissionalId}`);
  return { ok: true };
}

export async function excluirBloqueioAgenda(id: string): Promise<Resultado> {
  await exigirPerfil("dona");
  if (!ID_BLOQUEIO.test(id)) return erro("Bloqueio inválido.");
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("bloqueios_agenda")
      .delete()
      .eq("id", id)
      .select("colaborador_id");
    if (error) return erro(mensagemErroBanco(error));
    if (!data?.length) return erro("Bloqueio não encontrado.");
    revalidatePath(`/equipe/${data[0].colaborador_id}`);
  } catch {
    return erro(ERRO_INESPERADO);
  }
  revalidatePath("/agenda");
  return { ok: true };
}
