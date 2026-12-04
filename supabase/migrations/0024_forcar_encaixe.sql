-- =============================================================================
-- 0024_forcar_encaixe — "Forçar encaixe" na agenda.
--
-- Antes: a constraint agendamentos_sem_sobreposicao impedia qualquer
-- sobreposição de agendamentos não cancelados da mesma profissional.
-- Agora: agendamento marcado como encaixe (a equipe confirmou "Forçar
-- encaixe") fica fora da regra e pode ocupar o mesmo horário de outro.
-- Os demais continuam sem poder se sobrepor entre si (23P01).
-- =============================================================================
set lock_timeout = '5s';

alter table public.agendamentos
  add column encaixe boolean not null default false;

comment on column public.agendamentos.encaixe is
  'Encaixe forçado pela equipe: pode sobrepor outro atendimento da mesma profissional.';

alter table public.agendamentos drop constraint agendamentos_sem_sobreposicao;
alter table public.agendamentos add constraint agendamentos_sem_sobreposicao
  exclude using gist (
    profissional_id extensions.gist_uuid_ops with =,
    tstzrange(inicio, fim, '[)') with &&
  ) where (status <> 'cancelado' and not encaixe);
