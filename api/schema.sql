-- Marca Natação: base de dados das inscrições (Postgres no Railway)
-- A API aplica este ficheiro ao arrancar. Pode correr-se várias vezes sem estragar dados.
--
-- Cada pedido da API corre com o papel "authenticated" (ou "anon") e com app.user_id
-- definido para o utilizador que fez login, por isso as regras abaixo (RLS) aplicam-se
-- tal como numa base de dados Supabase.

create extension if not exists pgcrypto;

do $$ begin create role authenticated nologin; exception when duplicate_object then null; end $$;
do $$ begin create role anon nologin; exception when duplicate_object then null; end $$;

create schema if not exists auth;
create table if not exists auth.users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(email) and char_length(email) <= 200),
  senha text not null,
  papel text not null check (papel in ('atleta', 'treinador', 'empresa', 'organizacao')),
  criado_em timestamptz not null default now()
);
create table if not exists auth.sessoes (
  token_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null
);
create index if not exists sessoes_user on auth.sessoes (user_id);
create or replace function auth.uid() returns uuid language sql stable as
$f$ select nullif(current_setting('app.user_id', true), '')::uuid $f$;
grant usage on schema auth to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
grant usage on schema public to authenticated, anon;


-- ---------------------------------------------------------------- organização
create table if not exists public.admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  criado_em timestamptz not null default now()
);

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;

-- utilizadores normais (não a organização nem as funções abaixo) não podem mexer em campos reservados
create or replace function public.pedido_de_utilizador() returns boolean
language sql stable as
$$ select current_user in ('authenticated', 'anon') and not public.is_admin() $$;

-- ---------------------------------------------------------------- tabelas
create table if not exists public.empresas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (char_length(nome) between 2 and 120),
  nif text not null check (nif ~ '^[0-9]{9}$'),
  setor text check (char_length(setor) <= 80),
  nome_equipa text not null check (char_length(nome_equipa) between 2 and 60),
  contacto text not null check (char_length(contacto) between 2 and 120),
  email text not null check (char_length(email) <= 200),
  tel text check (char_length(tel) <= 30),
  compromissos text check (char_length(compromissos) <= 600),
  sem_treinador boolean not null default false,
  estado text not null default 'pendente' check (estado in ('pendente', 'aprovada', 'rejeitada')),
  pago boolean not null default false,
  nota_org text,
  consentimento_em timestamptz not null default now(),
  criado_em timestamptz not null default now()
);

create table if not exists public.treinadores (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (char_length(nome) between 2 and 120),
  email text not null check (char_length(email) <= 200),
  tel text check (char_length(tel) <= 30),
  clube text not null check (char_length(clube) between 2 and 120),
  grau text not null check (grau in ('Grau I', 'Grau II', 'Grau III', 'Grau IV')),
  experiencia text check (char_length(experiencia) <= 500),
  estado text not null default 'pendente' check (estado in ('pendente', 'aprovado', 'rejeitado')),
  nota_org text,
  equipa uuid references public.empresas(id) on delete set null,
  consentimento_em timestamptz not null default now(),
  criado_em timestamptz not null default now()
);

create table if not exists public.atletas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique default auth.uid() references auth.users(id) on delete cascade,
  nome text not null check (char_length(nome) between 2 and 120),
  genero char(1) not null check (genero in ('F', 'M')),
  ano int not null check (ano between 1940 and 2015),
  email text not null check (char_length(email) <= 200),
  tel text check (char_length(tel) <= 30),
  clube text not null check (char_length(clube) between 2 and 120),
  licenca text not null check (char_length(licenca) between 1 and 40),
  doc_path text,
  doc_nome text check (char_length(doc_nome) <= 200),
  prova text not null check (prova in ('50L','100L','200L','50C','100C','50B','100B','50M','100M','200E')),
  piscina smallint not null check (piscina in (25, 50)),
  tempo text not null check (tempo ~ '^([0-9]+:)?[0-9]{1,2}([.,][0-9]{1,2})?$'),
  competicao text check (char_length(competicao) <= 120),
  data_resultado date,
  pontos int check (pontos between 0 and 1300),
  pontos_validados int check (pontos_validados between 0 and 1300),
  provas text[] not null default '{}',
  comunicacao boolean not null default false,
  ee_nome text check (char_length(ee_nome) <= 120),
  ee_consentimento boolean not null default false,
  estado text not null default 'pendente' check (estado in ('pendente', 'aprovado', 'rejeitado')),
  nota_org text,
  equipa uuid references public.empresas(id) on delete set null,
  consentimento_em timestamptz not null default now(),
  criado_em timestamptz not null default now()
);

create table if not exists public.convites (
  id uuid primary key default gen_random_uuid(),
  empresa_id uuid not null references public.empresas(id) on delete cascade,
  tipo text not null check (tipo in ('atleta', 'treinador')),
  atleta_id uuid references public.atletas(id) on delete cascade,
  treinador_id uuid references public.treinadores(id) on delete cascade,
  estado text not null default 'pendente' check (estado in ('pendente', 'aceite', 'recusado', 'anulado', 'expirado')),
  criado_em timestamptz not null default now(),
  respondido_em timestamptz,
  check ((tipo = 'atleta' and atleta_id is not null and treinador_id is null)
      or (tipo = 'treinador' and treinador_id is not null and atleta_id is null))
);
create unique index if not exists convites_atleta_unico on public.convites (empresa_id, atleta_id) where atleta_id is not null and estado in ('pendente', 'aceite');
create unique index if not exists convites_treinador_unico on public.convites (empresa_id) where tipo = 'treinador' and estado in ('pendente', 'aceite');
create index if not exists convites_atleta on public.convites (atleta_id);
create index if not exists convites_treinador on public.convites (treinador_id);

-- ---------------------------------------------------------------- proteção de campos reservados
create or replace function public.proteger_inscricao() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.pedido_de_utilizador() then return new; end if;
  if tg_op = 'INSERT' then
    new.user_id := auth.uid();
    new.estado := 'pendente';
    new.nota_org := null;
    new.criado_em := now();
    new.consentimento_em := now();
    if tg_table_name in ('atletas', 'treinadores') then new.equipa := null; end if;
    if tg_table_name = 'atletas' then new.pontos_validados := null; end if;
    if tg_table_name = 'empresas' then new.pago := false; new.sem_treinador := false; end if;
  else
    new.user_id := old.user_id;
    new.estado := old.estado;
    new.nota_org := old.nota_org;
    new.criado_em := old.criado_em;
    new.consentimento_em := old.consentimento_em;
    if tg_table_name in ('atletas', 'treinadores') then new.equipa := old.equipa; end if;
    if tg_table_name = 'atletas' then new.pontos_validados := old.pontos_validados; end if;
    if tg_table_name = 'empresas' then new.pago := old.pago; new.sem_treinador := old.sem_treinador; end if;
  end if;
  if tg_table_name = 'atletas' then
    if new.doc_path is not null and split_part(new.doc_path, '/', 1) <> auth.uid()::text then
      raise exception 'Documento inválido.';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists proteger on public.empresas;
create trigger proteger before insert or update on public.empresas for each row execute function public.proteger_inscricao();
drop trigger if exists proteger on public.treinadores;
create trigger proteger before insert or update on public.treinadores for each row execute function public.proteger_inscricao();
drop trigger if exists proteger on public.atletas;
create trigger proteger before insert or update on public.atletas for each row execute function public.proteger_inscricao();

-- ---------------------------------------------------------------- RLS
alter table public.admins enable row level security;
alter table public.empresas enable row level security;
alter table public.treinadores enable row level security;
alter table public.atletas enable row level security;
alter table public.convites enable row level security;

drop policy if exists "ver-se" on public.admins;
create policy "ver-se" on public.admins for select to authenticated using (user_id = auth.uid());

-- empresas: a própria empresa e a organização
drop policy if exists "ler" on public.empresas;
create policy "ler" on public.empresas for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "inscrever" on public.empresas;
create policy "inscrever" on public.empresas for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "editar" on public.empresas;
create policy "editar" on public.empresas for update to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "apagar" on public.empresas;
create policy "apagar" on public.empresas for delete to authenticated using (public.is_admin());

-- treinadores e atletas: o próprio (edita enquanto pendente) e a organização
drop policy if exists "ler" on public.treinadores;
create policy "ler" on public.treinadores for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "inscrever" on public.treinadores;
create policy "inscrever" on public.treinadores for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "editar" on public.treinadores;
create policy "editar" on public.treinadores for update to authenticated using ((user_id = auth.uid() and estado = 'pendente') or public.is_admin());
drop policy if exists "apagar" on public.treinadores;
create policy "apagar" on public.treinadores for delete to authenticated using (public.is_admin());

drop policy if exists "ler" on public.atletas;
create policy "ler" on public.atletas for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists "inscrever" on public.atletas;
create policy "inscrever" on public.atletas for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "editar" on public.atletas;
create policy "editar" on public.atletas for update to authenticated using ((user_id = auth.uid() and estado = 'pendente') or public.is_admin());
drop policy if exists "apagar" on public.atletas;
create policy "apagar" on public.atletas for delete to authenticated using (public.is_admin());

-- convites: só a organização lê diretamente; o resto passa pelas funções abaixo
drop policy if exists "organizacao" on public.convites;
create policy "organizacao" on public.convites for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------- funções para empresas
create or replace function public.minha_empresa() returns public.empresas
language plpgsql stable security definer set search_path = public as $$
declare e public.empresas;
begin
  select * into e from public.empresas where user_id = auth.uid() and estado = 'aprovada';
  if not found then raise exception 'Só empresas confirmadas pela organização têm acesso a esta área.'; end if;
  return e;
end $$;

create or replace function public.atletas_disponiveis()
returns table (id uuid, nome text, genero char(1), ano int, clube text, prova text, piscina smallint, tempo text, provas text[], comunicacao boolean, pontos int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then perform public.minha_empresa(); end if;
  return query
    select a.id, a.nome, a.genero, a.ano, a.clube, a.prova, a.piscina, a.tempo, a.provas, a.comunicacao, a.pontos_validados
    from public.atletas a
    where a.estado = 'aprovado' and a.equipa is null and a.pontos_validados is not null
    order by a.pontos_validados desc;
end $$;

create or replace function public.treinadores_disponiveis()
returns table (id uuid, nome text, clube text, grau text, experiencia text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then perform public.minha_empresa(); end if;
  return query
    select t.id, t.nome, t.clube, t.grau, t.experiencia
    from public.treinadores t
    where t.estado = 'aprovado' and t.equipa is null
    order by t.nome;
end $$;

create or replace function public.equipa_empresa()
returns table (convite_id uuid, tipo text, estado text, pessoa_id uuid, nome text, genero char(1), clube text, prova text, piscina smallint, tempo text, pontos int, grau text)
language plpgsql stable security definer set search_path = public as $$
declare e public.empresas;
begin
  e := public.minha_empresa();
  return query
    select c.id, c.tipo, c.estado, coalesce(a.id, t.id), coalesce(a.nome, t.nome), a.genero, coalesce(a.clube, t.clube),
           a.prova, a.piscina, a.tempo, a.pontos_validados, t.grau
    from public.convites c
    left join public.atletas a on a.id = c.atleta_id
    left join public.treinadores t on t.id = c.treinador_id
    where c.empresa_id = e.id and c.estado in ('pendente', 'aceite', 'recusado')
    order by c.criado_em;
end $$;

create or replace function public.definir_sem_treinador(p_valor boolean) returns void
language plpgsql security definer set search_path = public as $$
declare e public.empresas;
begin
  e := public.minha_empresa();
  update public.empresas set sem_treinador = p_valor where id = e.id;
end $$;

create or replace function public.convidar_treinador(p_treinador uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare e public.empresas; t public.treinadores; novo uuid;
begin
  e := public.minha_empresa();
  perform 1 from public.empresas where id = e.id for update;
  select * into t from public.treinadores where id = p_treinador for update;
  if not found or t.estado <> 'aprovado' or t.equipa is not null then raise exception 'Treinador indisponível.'; end if;
  if exists (select 1 from public.convites where empresa_id = e.id and tipo = 'treinador' and estado in ('pendente', 'aceite')) then
    raise exception 'A equipa já tem um convite de treinador ativo.';
  end if;
  if exists (select 1 from public.convites where empresa_id = e.id and treinador_id = t.id and estado = 'recusado') then
    raise exception 'Este treinador já recusou o convite.';
  end if;
  insert into public.convites (empresa_id, tipo, treinador_id) values (e.id, 'treinador', t.id) returning id into novo;
  update public.empresas set sem_treinador = false where id = e.id;
  return novo;
end $$;

-- Regras do plantel: 5 F + 5 M e média World Aquatics até 800.
-- Um convite só é aceite se ainda for possível completar a equipa dentro da média
-- com os atletas disponíveis de menos pontos.
create or replace function public.convidar_atleta(p_atleta uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  e public.empresas; a public.atletas; novo uuid;
  nf int; nm int; soma int; resta_f int; resta_m int; minimo int;
begin
  e := public.minha_empresa();
  perform 1 from public.empresas where id = e.id for update;
  select * into a from public.atletas where id = p_atleta for update;
  if not found or a.estado <> 'aprovado' or a.equipa is not null or a.pontos_validados is null then
    raise exception 'Atleta indisponível.';
  end if;
  if exists (select 1 from public.convites where empresa_id = e.id and atleta_id = a.id and estado in ('pendente', 'aceite', 'recusado')) then
    raise exception 'Este atleta já foi convidado pela equipa.';
  end if;

  select count(*) filter (where x.genero = 'F'), count(*) filter (where x.genero = 'M'), coalesce(sum(x.pontos_validados), 0)
    into nf, nm, soma
  from public.convites c join public.atletas x on x.id = c.atleta_id
  where c.empresa_id = e.id and c.estado in ('pendente', 'aceite');

  if a.genero = 'F' and nf >= 5 then raise exception 'A equipa já tem 5 atletas femininas.'; end if;
  if a.genero = 'M' and nm >= 5 then raise exception 'A equipa já tem 5 atletas masculinos.'; end if;

  resta_f := 5 - nf - (case when a.genero = 'F' then 1 else 0 end);
  resta_m := 5 - nm - (case when a.genero = 'M' then 1 else 0 end);

  with livres as (
    select x.genero, x.pontos_validados p,
           row_number() over (partition by x.genero order by x.pontos_validados) r
    from public.atletas x
    where x.estado = 'aprovado' and x.equipa is null and x.pontos_validados is not null and x.id <> a.id
      and not exists (select 1 from public.convites c where c.empresa_id = e.id and c.atleta_id = x.id and c.estado in ('pendente', 'aceite'))
  )
  select coalesce(sum(p), 0) into minimo from livres
  where (genero = 'F' and r <= resta_f) or (genero = 'M' and r <= resta_m);

  if soma + a.pontos_validados + minimo > 800 * 10 then
    raise exception 'Com este atleta a média passaria os 800 pontos, mesmo completando a equipa com os atletas disponíveis de menos pontos.';
  end if;

  insert into public.convites (empresa_id, tipo, atleta_id) values (e.id, 'atleta', a.id) returning id into novo;
  return novo;
end $$;

create or replace function public.anular_convite(p_convite uuid) returns void
language plpgsql security definer set search_path = public as $$
declare e public.empresas;
begin
  e := public.minha_empresa();
  update public.convites set estado = 'anulado', respondido_em = now()
  where id = p_convite and empresa_id = e.id and estado = 'pendente';
  if not found then raise exception 'Só é possível anular convites pendentes da sua equipa.'; end if;
end $$;

-- ---------------------------------------------------------------- funções para atletas e treinadores
create or replace function public.meus_convites()
returns table (convite_id uuid, tipo text, estado text, empresa text, nome_equipa text, setor text, compromissos text, criado_em timestamptz)
language sql stable security definer set search_path = public as $$
  select c.id, c.tipo, c.estado, e.nome, e.nome_equipa, e.setor, e.compromissos, c.criado_em
  from public.convites c
  join public.empresas e on e.id = c.empresa_id
  left join public.atletas a on a.id = c.atleta_id
  left join public.treinadores t on t.id = c.treinador_id
  where (a.user_id = auth.uid() or t.user_id = auth.uid()) and c.estado in ('pendente', 'aceite', 'recusado', 'expirado')
  order by c.criado_em desc
$$;

create or replace function public.responder_convite(p_convite uuid, p_aceitar boolean) returns void
language plpgsql security definer set search_path = public as $$
declare c public.convites; dono uuid; tem_equipa uuid;
begin
  select * into c from public.convites where id = p_convite for update;
  if not found then raise exception 'Convite não encontrado.'; end if;
  if c.tipo = 'atleta' then
    select user_id, equipa into dono, tem_equipa from public.atletas where id = c.atleta_id for update;
  else
    select user_id, equipa into dono, tem_equipa from public.treinadores where id = c.treinador_id for update;
  end if;
  if dono is distinct from auth.uid() then raise exception 'Sem permissão para responder a este convite.'; end if;
  if c.estado <> 'pendente' then raise exception 'Este convite já não está pendente.'; end if;

  if not p_aceitar then
    update public.convites set estado = 'recusado', respondido_em = now() where id = c.id;
    return;
  end if;
  if tem_equipa is not null then raise exception 'Já fazes parte de uma equipa.'; end if;

  update public.convites set estado = 'aceite', respondido_em = now() where id = c.id;
  if c.tipo = 'atleta' then
    update public.atletas set equipa = c.empresa_id where id = c.atleta_id;
    update public.convites set estado = 'expirado', respondido_em = now()
      where atleta_id = c.atleta_id and estado = 'pendente' and id <> c.id;
  else
    update public.treinadores set equipa = c.empresa_id where id = c.treinador_id;
    update public.convites set estado = 'expirado', respondido_em = now()
      where treinador_id = c.treinador_id and estado = 'pendente' and id <> c.id;
  end if;
end $$;

-- ---------------------------------------------------------------- dados públicos (rubricas do site)
create or replace function public.equipas_publicas()
returns table (nome_equipa text, empresa text, setor text, treinador text, atletas jsonb)
language sql stable security definer set search_path = public as $$
  select e.nome_equipa, e.nome, e.setor,
    (select t.nome from public.treinadores t where t.equipa = e.id limit 1),
    coalesce((select jsonb_agg(jsonb_build_object('nome', a.nome, 'genero', a.genero, 'clube', a.clube) order by a.genero, a.nome)
              from public.atletas a where a.equipa = e.id), '[]'::jsonb)
  from public.empresas e
  where e.estado = 'aprovada'
  order by e.nome_equipa
$$;

-- ---------------------------------------------------------------- permissões das funções
revoke execute on function public.minha_empresa(), public.atletas_disponiveis(), public.treinadores_disponiveis(),
  public.equipa_empresa(), public.definir_sem_treinador(boolean), public.convidar_treinador(uuid),
  public.convidar_atleta(uuid), public.anular_convite(uuid), public.meus_convites(),
  public.responder_convite(uuid, boolean), public.equipas_publicas(), public.is_admin()
  from public, anon;
grant execute on function public.atletas_disponiveis(), public.treinadores_disponiveis(),
  public.equipa_empresa(), public.definir_sem_treinador(boolean), public.convidar_treinador(uuid),
  public.convidar_atleta(uuid), public.anular_convite(uuid), public.meus_convites(),
  public.responder_convite(uuid, boolean), public.is_admin()
  to authenticated;
grant execute on function public.equipas_publicas() to anon, authenticated;
revoke execute on function public.minha_empresa() from authenticated;


-- ---------------------------------------------------------------- permissões das tabelas
grant select, insert, update, delete on public.empresas, public.treinadores, public.atletas, public.convites to authenticated;
grant select on public.admins to authenticated;
revoke all on public.empresas, public.treinadores, public.atletas, public.convites, public.admins from anon;
