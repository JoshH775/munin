alter table channel_settings add column thread_of text;
alter table channel_settings rename to channel_meta;
alter table channel_meta rename column last_encoded_at to encoded_up_to;
