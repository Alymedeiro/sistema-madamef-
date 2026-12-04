import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { comoSuperusuario, criarUsuario, esperarErroSql, fecharConexoes, resetarBanco } from "./helpers";

// 0024: agendamento com encaixe = true pode sobrepor outro da mesma profissional.

let prof: string;
let cli: string;
let servico: string;

const SQL = `insert into agendamentos (cliente_id, profissional_id, servico_id, inicio, fim, encaixe)
  values ($1, $2, $3, now() + interval '1 day', now() + interval '1 day 1 hour', $4) returning id`;

beforeAll(async () => {
  await resetarBanco();
  ({ colaboradorId: prof } = await criarUsuario("profissional"));
  await comoSuperusuario(async (c) => {
    cli = (await c.query<{ id: string }>("insert into clientes (nome, aceite_lgpd_em) values ('Ana', now()) returning id")).rows[0].id;
    const cat = (await c.query<{ id: string }>("insert into categorias_servico (nome) values ('F') returning id")).rows[0].id;
    servico = (
      await c.query<{ id: string }>(
        "insert into servicos (nome, categoria_id, duracao_min, preco_centavos) values ('Cílios', $1, 90, 1000) returning id",
        [cat],
      )
    ).rows[0].id;
  });
});

afterAll(fecharConexoes);

describe("forçar encaixe", () => {
  it("sem encaixe, sobreposição continua proibida (23P01)", async () => {
    await expect(
      comoSuperusuario(async (c) => {
        await c.query(SQL, [cli, prof, servico, false]);
        await esperarErroSql(c.query(SQL, [cli, prof, servico, false]), "23P01");
        throw new Error("desfaz");
      }),
    ).rejects.toThrow("desfaz");
  });

  it("com encaixe = true, os dois ficam no mesmo horário", async () => {
    await comoSuperusuario(async (c) => {
      await c.query(SQL, [cli, prof, servico, false]);
      const r = await c.query(SQL, [cli, prof, servico, true]);
      expect(r.rowCount).toBe(1);
      const n = await c.query("select count(*)::int as n from agendamentos where profissional_id = $1", [prof]);
      expect(n.rows[0].n).toBe(2);
    });
  });
});
