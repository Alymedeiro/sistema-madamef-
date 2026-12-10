-- =============================================================================
-- 0025_motivo_cancelamento — motivo informado ao cancelar um agendamento.
--
-- A agenda pede o motivo ao cancelar (lista curta + "Outro"); a Visão geral do
-- Financeiro mostra os cancelamentos por motivo. Cancelamentos antigos ficam
-- sem motivo ("Sem motivo informado").
-- =============================================================================
set lock_timeout = '5s';

alter table public.agendamentos
  add column cancelado_motivo text
    check (cancelado_motivo is null or char_length(cancelado_motivo) between 1 and 200);

comment on column public.agendamentos.cancelado_motivo is
  'Motivo informado pela equipe ao cancelar (vale só com status cancelado).';
