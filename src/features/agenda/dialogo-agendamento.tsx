"use client";

import { useEffect, useId, useState, useTransition } from "react";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select } from "@/components/ui/select";
import { salvarAgendamento } from "@/app/(app)/agenda/actions";
import { pacotesDisponiveis } from "@/app/(app)/clientes/ficha/pacotes";
import {
  agendamentoSchema,
  MAX_SERVICOS_EXTRAS,
  type AgendamentoInput,
} from "@/app/(app)/agenda/schemas";
import { calcularFim, MENSAGEM_VALIDACAO } from "@/lib/dominio/agenda";
import { formatarBRL } from "@/lib/dominio/dinheiro";
import { combinarDataHora, dataNoFuso, horaNoFuso } from "@/lib/dominio/tempo";
import type { AgendamentoAgenda, ProfissionalAgenda, ServicoAgenda } from "./dados-agenda";
import {
  pacoteMantido,
  pacoteOferecido,
  pacoteParaEnvio,
  usarPacotePorPadrao,
  type PacoteOriginal,
} from "./pacote-agendamento";
import { SeletorCliente, type ClienteEscolhida } from "./seletor-cliente";
import { SeletorServico } from "./seletor-servico";

export type EstadoDialogo =
  | { modo: "novo"; profissionalId: string; data: string; hora: string }
  | { modo: "editar"; agendamento: AgendamentoAgenda };

export type MotivoEncaixe = "fora_da_jornada" | "horario_ocupado";
export type Forcados = { jornada: boolean; encaixe: boolean };
export const SEM_FORCAR: Forcados = { jornada: false, encaixe: false };

/** Marca o motivo confirmado no diálogo como forçado. */
export function forcar(f: Forcados, motivo: MotivoEncaixe): Forcados {
  return motivo === "fora_da_jornada" ? { ...f, jornada: true } : { ...f, encaixe: true };
}

const TEXTO_ENCAIXE: Record<MotivoEncaixe, { titulo: string; descricao: string; sim: string }> = {
  fora_da_jornada: {
    titulo: "Encaixar mesmo assim?",
    descricao: MENSAGEM_VALIDACAO.fora_da_jornada,
    sim: "Sim, encaixar",
  },
  horario_ocupado: {
    titulo: "Horário ocupado. Forçar encaixe?",
    descricao:
      "Já existe um atendimento desta profissional neste horário. Se confirmar, os dois ficam no mesmo horário (lado a lado na agenda).",
    sim: "Sim, forçar encaixe",
  },
};

/** Segundo diálogo: fora da jornada ou horário já ocupado ("Forçar encaixe"). */
export function DialogoEncaixe({
  motivo,
  pendente = false,
  onConfirmar,
  onCancelar,
}: {
  motivo: MotivoEncaixe | null;
  pendente?: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const texto = TEXTO_ENCAIXE[motivo ?? "fora_da_jornada"];
  return (
    <Dialog open={!!motivo} onOpenChange={(v) => !v && onCancelar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{texto.titulo}</DialogTitle>
          <DialogDescription>{texto.descricao}</DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onCancelar} disabled={pendente}>
            Não, escolher outro horário
          </Button>
          <Button type="button" onClick={onConfirmar} disabled={pendente}>
            {texto.sim}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type Props = {
  estado: EstadoDialogo | null;
  profissionais: ProfissionalAgenda[];
  servicos: ServicoAgenda[];
  onFechar: () => void;
};

/** Novo agendamento ou remarcação pelo formulário (dona e recepção). */
export function DialogoAgendamento({ estado, profissionais, servicos, onFechar }: Props) {
  const chave =
    estado?.modo === "editar"
      ? `editar-${estado.agendamento.id}`
      : estado
        ? `novo-${estado.profissionalId}-${estado.data}-${estado.hora}`
        : "fechado";
  return (
    <Dialog open={!!estado} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent>
        {estado && (
          <FormularioAgendamento
            key={chave}
            estado={estado}
            profissionais={profissionais}
            servicos={servicos}
            onSalvo={onFechar}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

function valoresIniciais(estado: EstadoDialogo) {
  if (estado.modo === "novo") {
    return {
      cliente: null as ClienteEscolhida | null,
      profissionalId: estado.profissionalId,
      servicoId: "",
      data: estado.data,
      hora: estado.hora,
      observacoes: "",
      extras: [] as string[],
      /** Minutos; vazio = duração do serviço. */
      duracao: "",
    };
  }
  const a = estado.agendamento;
  return {
    cliente: { id: a.clienteId, nome: a.clienteNome } as ClienteEscolhida | null,
    profissionalId: a.profissionalId,
    servicoId: a.servicoId,
    data: dataNoFuso(a.inicio),
    hora: horaNoFuso(a.inicio),
    observacoes: a.observacoes ?? "",
    extras: [] as string[],
    duracao: String(Math.round((new Date(a.fim).getTime() - new Date(a.inicio).getTime()) / 60_000)),
  };
}

/** Horário de cada serviço em sequência ("09:15–09:35"); vazio se faltar dado. */
function horariosEmSequencia(
  data: string,
  hora: string,
  duracoes: (number | undefined)[],
): (string | undefined)[] {
  let inicio: Date;
  try {
    inicio = combinarDataHora(data, hora);
  } catch {
    return duracoes.map(() => undefined);
  }
  const saida: (string | undefined)[] = [];
  let atual: Date | null = inicio;
  for (const duracao of duracoes) {
    if (!atual || duracao === undefined) {
      saida.push(undefined);
      atual = null;
      continue;
    }
    const fim = calcularFim(atual, duracao);
    saida.push(`${horaNoFuso(atual)}–${horaNoFuso(fim)}`);
    atual = fim;
  }
  return saida;
}

function FormularioAgendamento({
  estado,
  profissionais,
  servicos,
  onSalvo,
}: {
  estado: EstadoDialogo;
  profissionais: ProfissionalAgenda[];
  servicos: ServicoAgenda[];
  onSalvo: () => void;
}) {
  const id = useId();
  const [v, setV] = useState(() => valoresIniciais(estado));
  const [erro, setErro] = useState<string | null>(null);
  const [erroCliente, setErroCliente] = useState<string | undefined>();
  const [aviso, setAviso] = useState<{ motivo: MotivoEncaixe; forcados: Forcados } | null>(null);
  const [pendente, iniciar] = useTransition();
  const [pacotes, setPacotes] = useState<{ id: string; restantes: number; validade: string | null }[]>([]);

  const editando = estado.modo === "editar";
  const profissional = profissionais.find((p) => p.id === v.profissionalId);
  const servicosDaProfissional = servicos.filter(
    (s) => s.ativo && profissional?.servicoIds.includes(s.id),
  );

  // Na edição: o pacote já vinculado e com qual cliente/serviço foi salvo.
  const [original] = useState<PacoteOriginal | null>(() => {
    if (estado.modo !== "editar") return null;
    const a = estado.agendamento;
    return {
      pacoteId: a.pacoteVendidoId,
      clienteId: a.clienteId,
      servicoId: a.servicoId,
      restantes: a.pacote ? Math.max(0, a.pacote.total - a.pacote.usadas) : null,
    };
  });
  const usarPorPadrao = usarPacotePorPadrao(original);
  const [usarPacote, setUsarPacote] = useState(usarPorPadrao);
  const clienteId = v.cliente?.id;
  const escolha = { original, clienteId, servicoId: v.servicoId };
  const mantido = pacoteMantido(escolha);

  // Cliente + serviço escolhidos (e sem pacote vinculado que continue valendo):
  // procura pacote com sessão disponível. Trocar cliente/serviço limpa a lista antiga.
  useEffect(() => {
    setPacotes([]);
    setUsarPacote(usarPorPadrao);
    if (mantido || !clienteId || !v.servicoId) return;
    let ativo = true;
    pacotesDisponiveis(clienteId, v.servicoId)
      .then((lista) => {
        if (!ativo) return;
        setPacotes(lista);
        setUsarPacote(usarPorPadrao);
      })
      .catch(() => ativo && setPacotes([]));
    return () => {
      ativo = false;
    };
  }, [mantido, clienteId, v.servicoId, usarPorPadrao]);

  const escolhidos = [v.servicoId, ...v.extras].map((sid) => servicos.find((s) => s.id === sid));
  // Encaixe: a duração do 1º serviço pode ser diferente da cadastrada.
  const duracaoDigitada = v.duracao.trim() === "" ? undefined : Number(v.duracao);
  const duracaoPadrao = escolhidos[0]?.duracaoMin;
  const duracaoPrimeiro =
    duracaoDigitada !== undefined && Number.isFinite(duracaoDigitada) && duracaoDigitada > 0
      ? duracaoDigitada
      : duracaoPadrao;
  const horarios = horariosEmSequencia(
    v.data,
    v.hora,
    escolhidos.map((s, i) => (i === 0 && s ? duracaoPrimeiro : s?.duracaoMin)),
  );
  const ultimo = horarios[horarios.length - 1];
  const resumo =
    ultimo && escolhidos.every(Boolean)
      ? {
          termino: ultimo.split("–")[1],
          total: escolhidos.reduce((t, s) => t + (s?.precoCentavos ?? 0), 0),
        }
      : null;

  const pacote = pacoteOferecido({ ...escolha, disponiveis: pacotes });
  const pacoteVendidoId = pacoteParaEnvio({ ...escolha, oferecido: pacote, usar: usarPacote });

  function dados(f: Forcados): AgendamentoInput {
    return {
      id: editando ? estado.agendamento.id : undefined,
      clienteId: v.cliente?.id ?? "",
      profissionalId: v.profissionalId,
      servicoId: v.servicoId,
      data: v.data,
      hora: v.hora,
      observacoes: v.observacoes,
      forcarForaJornada: f.jornada,
      forcarEncaixe: f.encaixe,
      ...(duracaoDigitada !== undefined ? { duracaoMin: duracaoDigitada } : {}),
      ...(pacoteVendidoId !== undefined ? { pacoteVendidoId } : {}),
      ...(editando ? {} : { servicosExtras: v.extras }),
    };
  }

  function enviar(f: Forcados) {
    const entrada = dados(f);
    const check = agendamentoSchema.safeParse(entrada);
    if (!v.cliente) {
      setErroCliente("Escolha ou cadastre a cliente.");
      return;
    }
    setErroCliente(undefined);
    if (!check.success) {
      setErro(check.error.issues[0].message);
      return;
    }
    setErro(null);
    iniciar(async () => {
      const r = await salvarAgendamento(entrada);
      if (r.ok) {
        setAviso(null);
        toast.success(
          editando
            ? "Agendamento atualizado."
            : v.extras.length > 0
              ? `${v.extras.length + 1} serviços agendados em sequência.`
              : "Agendamento criado.",
        );
        onSalvo();
      } else if ("aviso" in r) {
        setAviso({ motivo: r.aviso, forcados: f });
      } else {
        setAviso(null);
        setErro(r.erro);
      }
    });
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{editando ? "Remarcar agendamento" : "Novo agendamento"}</DialogTitle>
        <DialogDescription>Horários de São Paulo.</DialogDescription>
      </DialogHeader>

      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          enviar(SEM_FORCAR);
        }}
      >
        <SeletorCliente
          cliente={v.cliente}
          onEscolher={(cliente) => setV((x) => ({ ...x, cliente }))}
          erro={erroCliente}
        />

        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-prof`}>Profissional</Label>
          <Select
            id={`${id}-prof`}
            value={v.profissionalId}
            onChange={(e) =>
              setV((x) => ({ ...x, profissionalId: e.target.value, servicoId: "", extras: [] }))
            }
          >
            {profissionais.map((p) => (
              <option key={p.id} value={p.id} disabled={!p.aceitaAgendamento}>
                {p.nome}
                {p.aceitaAgendamento ? "" : p.ativa ? " (sem serviços ativos)" : " (inativa)"}
              </option>
            ))}
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-data`}>Data</Label>
            <Input
              id={`${id}-data`}
              type="date"
              value={v.data}
              onChange={(e) => setV((x) => ({ ...x, data: e.target.value }))}
              required
            />
          </div>
          <div className="flex flex-col gap-2">
            <Label htmlFor={`${id}-hora`}>Horário</Label>
            <Input
              id={`${id}-hora`}
              type="time"
              step={300}
              value={v.hora}
              onChange={(e) => setV((x) => ({ ...x, hora: e.target.value }))}
              required
            />
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <SeletorServico
            rotulo={v.extras.length > 0 ? "1º serviço" : "Serviço"}
            servicos={servicosDaProfissional}
            valor={v.servicoId}
            // Trocar o serviço volta para a duração dele.
            onEscolher={(servicoId) => setV((x) => ({ ...x, servicoId, duracao: "" }))}
            horario={v.extras.length > 0 ? horarios[0] : undefined}
          />
          {v.servicoId && duracaoPadrao !== undefined && (
            <div className="flex flex-col gap-2">
              <Label htmlFor={`${id}-duracao`}>Duração (minutos)</Label>
              <div className="flex flex-wrap items-center gap-2">
                <Input
                  id={`${id}-duracao`}
                  type="number"
                  inputMode="numeric"
                  min={5}
                  max={480}
                  step={5}
                  value={v.duracao === "" ? String(duracaoPadrao) : v.duracao}
                  onChange={(e) => setV((x) => ({ ...x, duracao: e.target.value }))}
                  className="w-28"
                  aria-describedby={`${id}-duracao-ajuda`}
                />
                {v.duracao !== "" && Number(v.duracao) !== duracaoPadrao && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setV((x) => ({ ...x, duracao: "" }))}
                  >
                    Voltar para {duracaoPadrao} min
                  </Button>
                )}
              </div>
              <p id={`${id}-duracao-ajuda`} className="text-sm text-muted-foreground">
                Padrão do serviço: {duracaoPadrao} min. Para encaixar, diminua a duração deste
                atendimento{horarios[0] ? ` (fica ${horarios[0]})` : ""}.
              </p>
            </div>
          )}
          {v.extras.map((servicoId, i) => (
            <SeletorServico
              key={i}
              rotulo={`${i + 2}º serviço`}
              servicos={servicosDaProfissional}
              valor={servicoId}
              horario={horarios[i + 1]}
              onEscolher={(novo) =>
                setV((x) => ({ ...x, extras: x.extras.map((e, j) => (j === i ? novo : e)) }))
              }
              onRemover={() => setV((x) => ({ ...x, extras: x.extras.filter((_, j) => j !== i) }))}
            />
          ))}
          {servicosDaProfissional.length === 0 && (
            <p className="text-sm text-muted-foreground">Esta profissional não tem serviços ativos.</p>
          )}
          {!editando && servicosDaProfissional.length > 0 && v.extras.length < MAX_SERVICOS_EXTRAS && (
            <Button
              type="button"
              variant="outline"
              className="self-start"
              onClick={() => setV((x) => ({ ...x, extras: [...x.extras, ""] }))}
            >
              <Plus aria-hidden />
              Adicionar outro serviço
            </Button>
          )}
          {v.extras.length > 0 && resumo && (
            <p className="rounded-md bg-blush px-3 py-2 text-sm" aria-live="polite">
              Termina às <strong>{resumo.termino}</strong> · Total <strong>{formatarBRL(resumo.total)}</strong>
            </p>
          )}
        </div>

        {pacote && (
          <label className="flex min-h-11 items-center gap-3 rounded-md border bg-blush p-3 text-sm font-medium">
            <input
              type="checkbox"
              className="size-5"
              checked={usarPacote}
              onChange={(e) => setUsarPacote(e.target.checked)}
            />
            Usar sessão do pacote{pacote.restantes !== null ? ` (restam ${pacote.restantes})` : ""}
          </label>
        )}

        <div className="flex flex-col gap-2">
          <Label htmlFor={`${id}-obs`}>Observações</Label>
          <textarea
            id={`${id}-obs`}
            value={v.observacoes}
            onChange={(e) => setV((x) => ({ ...x, observacoes: e.target.value }))}
            rows={3}
            maxLength={1000}
            className="min-h-11 w-full rounded-md border border-input bg-card px-3 py-2 text-base shadow-xs outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring md:text-sm"
          />
        </div>

        {erro && erro.includes("ocupado") && (
          <p className="text-sm text-muted-foreground">
            Dica: diminua a <strong>Duração</strong> acima para encaixar antes do próximo horário.
          </p>
        )}
        {erro && (
          <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            {erro}
          </p>
        )}

        <DialogFooter>
          <Button type="submit" disabled={pendente}>
            {pendente ? "Salvando…" : "Salvar"}
          </Button>
        </DialogFooter>
      </form>

      <DialogoEncaixe
        motivo={aviso?.motivo ?? null}
        pendente={pendente}
        onConfirmar={() => aviso && enviar(forcar(aviso.forcados, aviso.motivo))}
        onCancelar={() => setAviso(null)}
      />
    </>
  );
}
