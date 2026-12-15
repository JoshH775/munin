create function semantic_memory_not_on_threads() returns trigger as $$
begin
  if exists (select 1 from channel_meta where channel_id = new.channel_id and thread_of is not null) then
    raise exception 'threads keep no notes of their own; % is a thread', new.channel_id;
  end if;
  return new;
end
$$ language plpgsql;

create trigger semantic_memory_not_on_threads
before insert or update on semantic_memory
for each row execute function semantic_memory_not_on_threads();
