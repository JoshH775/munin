delete from channel_meta where thread_of not in (select channel_id from channel_meta);

alter table channel_meta
  add foreign key (thread_of) references channel_meta (channel_id) on delete cascade;
