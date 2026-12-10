import { FiltrosComissoes, ListaComissoes } from "@/features/comissoes/lista";
import { ResumoComissoes } from "@/features/comissoes/resumo";
import { AbaCaixa } from "@/features/financeiro/aba-caixa";
import { AcoesCabecalho } from "@/features/financeiro/acoes-cabecalho";
import { AbasFinanceiro } from "@/features/financeiro/abas";
import { CabecalhoFinanceiro } from "@/features/financeiro/cabecalho";
import { CartoesFinanceiro } from "@/features/financeiro/cartoes";
import { FiltroDePeriodo } from "@/features/financeiro/filtro-periodo";
import { FiltrosLista } from "@/features/financeiro/filtros-lista";
import { FluxoDeCaixa } from "@/features/financeiro/fluxo";
import { ListaPagar } from "@/features/financeiro/lista-pagar";
import { ListaReceber } from "@/features/financeiro/lista-receber";
import { PainelFinanceiro } from "@/features/financeiro/painel";
import { VisaoGeralFinanceiro } from "@/features/financeiro/visao-geral";
import { hrefExportarPdf, hrefFinanceiro } from "@/features/financeiro/url";
import { filtroSituacaoComissao } from "@/lib/dominio/comissoes";
import { filtroSituacao, periodoDoFiltro } from "@/lib/dominio/financeiro";
import { abaDoFinanceiro, abasDoFinanceiro, perfisComAcesso } from "@/lib/dominio/permissoes";
import { dataNoFuso } from "@/lib/dominio/tempo";
import { exigirPerfil } from "@/lib/sessao";
import { createClient } from "@/lib/supabase/server";
import { profissionalDoFiltro } from "./dados-comissoes";
import { carregarDadosDaPagina } from "./dados-pagina";

export const metadata = { title: "Financeiro | Madame Fê Clinic" };

type Parametro = string | string[] | undefined;
const primeiro = (v: Parametro) => (Array.isArray(v) ? v[0] : v);

export default async function FinanceiroPage({
  searchParams,
}: {
  searchParams: Promise<
    Record<
      | "aba"
      | "periodo"
      | "de"
      | "ate"
      | "situacao"
      | "busca"
      | "categoria"
      | "conta"
      | "novo"
      | "profissional",
      Parametro
    >
  >;
}) {
  const [{ colaborador }, sp] = await Promise.all([
    exigirPerfil(...perfisComAcesso("financeiro")),
    searchParams,
  ]);
  const ehDona = colaborador.perfil === "dona";
  // Recepção: só o Caixa do dia, sem cabeçalho, período, cartões nem outras abas.
  const aba = abaDoFinanceiro(colaborador.perfil, primeiro(sp.aba));

  if (!ehDona) {
    return (
      <div className="flex flex-col gap-6">
        <h1 className="font-titulo text-2xl font-semibold tracking-wide text-ouro-escuro">Caixa do dia</h1>
        <AbaCaixa ehDona={false} />
      </div>
    );
  }

  const agora = new Date();
  const hoje = dataNoFuso(agora);
  const periodo = periodoDoFiltro(
    { periodo: primeiro(sp.periodo), de: primeiro(sp.de), ate: primeiro(sp.ate) },
    agora,
  );
  const situacao = filtroSituacao(primeiro(sp.situacao));
  const busca = (primeiro(sp.busca) ?? "").slice(0, 60);
  const categoria = primeiro(sp.categoria) ?? "";
  const situacaoComissao = filtroSituacaoComissao(primeiro(sp.situacao));
  const profissionalId = profissionalDoFiltro(primeiro(sp.profissional));
  const supabase = await createClient();
  // Só a dona chega aqui: gerar_contas_fixas e resumo_financeiro recusam os outros perfis.
  const { resumo, proximos, colaboradoras, pagar, receber, fluxo, comissoes, visao } = await carregarDadosDaPagina(
    supabase,
    {
      aba,
      de: periodo.de,
      ate: periodo.ate,
      situacao,
      busca,
      categoria,
      hoje,
      agora,
      situacaoComissao,
      profissionalId,
    },
  );
  const filtroDaLista = { periodo: periodo.filtro, de: periodo.de, ate: periodo.ate, situacao, busca };
  const amanha = dataNoFuso(new Date(agora.getTime() + 86_400_000));
  const hrefReceber = hrefFinanceiro({ aba: "receber", periodo: periodo.filtro, de: periodo.de, ate: periodo.ate });

  return (
    <div className="flex flex-col gap-6">
      <CabecalhoFinanceiro>
        <AcoesCabecalho
          colaboradoras={colaboradoras}
          hoje={hoje}
          hrefNovaReceber={`${hrefReceber}&novo=1`}
          hrefExportarPdf={
            aba === "caixa" || aba === "visao"
              ? undefined
              : hrefExportarPdf({
                  aba,
                  ...periodo,
                  periodo: periodo.filtro,
                  situacao: aba === "comissoes" ? situacaoComissao : situacao,
                  busca,
                  categoria,
                  profissional: profissionalId ?? undefined,
                })
          }
        />
      </CabecalhoFinanceiro>
      <FiltroDePeriodo aba={aba} {...periodo} />
      <CartoesFinanceiro resumo={resumo} />
      <AbasFinanceiro
        abas={abasDoFinanceiro("dona")}
        atual={aba}
        periodo={periodo.filtro}
        de={periodo.de}
        ate={periodo.ate}
      >
        {aba === "pagar" && (
          <FiltrosLista aba="pagar" tipo="pagar" categoria={categoria} {...filtroDaLista} />
        )}
        {aba === "receber" && <FiltrosLista aba="receber" tipo="receber" {...filtroDaLista} />}
        {comissoes && (
          <FiltrosComissoes
            periodo={periodo.filtro}
            de={periodo.de}
            ate={periodo.ate}
            situacao={situacaoComissao}
            profissionalId={profissionalId}
            profissionais={comissoes.profissionais}
          />
        )}
      </AbasFinanceiro>
      {visao && (
        <VisaoGeralFinanceiro
          visao={visao}
          rotuloPeriodo={periodo.rotulo}
          hrefAgenda={`/agenda?data=${periodo.de}&visao=${periodo.de === periodo.ate ? "dia" : "mes"}`}
        />
      )}
      {aba === "painel" && <PainelFinanceiro proximos={proximos} hoje={hoje} amanha={amanha} />}
      {receber && (
        <ListaReceber
          contas={receber}
          hoje={hoje}
          abrirNova={primeiro(sp.novo) === "1"}
          hrefSemNovo={hrefReceber}
          destaque={primeiro(sp.conta)}
        />
      )}
      {pagar && <ListaPagar contas={pagar[0]} fixas={pagar[1]} hoje={hoje} destaque={primeiro(sp.conta)} />}
      {fluxo && <FluxoDeCaixa fluxo={fluxo} />}
      {comissoes && (
        <>
          <ResumoComissoes resumo={comissoes.resumo} totais={comissoes.totais} hoje={hoje} />
          <ListaComissoes linhas={comissoes.linhas} />
        </>
      )}
      {aba === "caixa" && <AbaCaixa ehDona />}
    </div>
  );
}
