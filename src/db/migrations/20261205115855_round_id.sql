alter table messages add column round_id uuid;

alter table tool_log add column round_id uuid not null default gen_random_uuid();
alter table tool_log alter column round_id drop default;
