create table attachments (
  id text primary key, -- Discord's attachment id
  message_id text not null references messages (id) on delete cascade,
  name text not null,
  content_type text not null,
  size int not null
);
