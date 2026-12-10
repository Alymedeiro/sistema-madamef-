import { describe, expect, it } from "vitest";
import { inicioDoMesAnterior, resumirAgendamentos, type LinhaAgendamentoVisao } from "./visao-geral";

const l = (o: Partial<LinhaAgendamentoVisao>): LinhaAgendamentoVisao => ({
  id: Math.random().toString(),
  inicio: "2026-12-10T12:00:00Z", // 09:00 SP
  fim: "2026-12-10T13:00:00Z",
  status: "pendente",
  valorCentavos: 10000,
  profissionalId: "p1",
  servicoNome: "Limpeza",
  ...o,
});

describe("resumirAgendamentos", () => {
  const agora = new Date("2026-12-10T12:30:00Z");
  const linhas = [
    l({ status: "atendido", valorCentavos: 15000 }),
    l({ status: "atendido", valorCentavos: 5000, servicoNome: "Design", profissionalId: "p2", inicio: "2026-12-11T12:00:00Z", fim: "2026-12-11T12:30:00Z" }),
    l({ status: "confirmado", valorCentavos: 20000 }),
    l({ status: "faltou", valorCentavos: 8000 }),
    l({ status: "cancelado", valorCentavos: 30000, canceladoMotivo: "Cliente desmarcou" }),
  ];
  const r = resumirAgendamentos(linhas, "2026-12-10", "2026-12-12", agora);

  it("soma quantidade e valor por situação; cancelado só em perdidos", () => {
    expect(r.agendados).toEqual({ qtd: 4, valor: 48000 });
    expect(r.atendidos).toEqual({ qtd: 2, valor: 20000 });
    expect(r.aRealizar).toEqual({ qtd: 1, valor: 20000 });
    expect(r.perdidos).toEqual({ qtd: 2, valor: 38000 });
    expect(r.ticketMedio).toBe(10000);
    expect(r.faltas).toEqual({ qtd: 1, valor: 8000 });
    expect(r.cancelados).toEqual({ qtd: 1, valor: 30000 });
    expect(r.taxaPerdidos).toBe(40);
    expect(r.motivos).toEqual([{ motivo: "Cliente desmarcou", qtd: 1 }]);
  });

  it("série por dia com zeros, serviços por quantidade e por profissional", () => {
    expect(r.agrupadoPor).toBe("dia");
    expect(r.serie.map((p) => [p.rotulo, p.valor])).toEqual([
      ["10/12", 3],
      ["11/12", 1],
      ["12/12", 0],
    ]);
    expect(r.servicos[0]).toEqual({ nome: "Limpeza", qtd: 2, valor: 35000 });
    expect(r.porProfissional.get("p1")).toEqual({ agendados: 3, atendidos: 1, valorAtendido: 15000 });
    expect(r.atendendoAgora).toBe(1);
  });

  it("período longo agrupa por mês", () => {
    const m = resumirAgendamentos([l({})], "2026-07-01", "2026-12-31", agora);
    expect(m.agrupadoPor).toBe("mes");
    expect(m.serie.map((p) => p.rotulo)).toEqual(["jul/26", "ago/26", "set/26", "out/26", "nov/26", "dez/26"]);
    expect(m.serie.at(-1)?.valor).toBe(1);
  });

  it("inicioDoMesAnterior", () => {
    expect(inicioDoMesAnterior("2026-12-10", 5)).toBe("2026-07-01");
    expect(inicioDoMesAnterior("2026-02-10", 3)).toBe("2025-11-01");
  });
});
