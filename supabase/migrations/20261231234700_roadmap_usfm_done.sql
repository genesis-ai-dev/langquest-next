-- The public roadmap: "Upload your own Bible files (USFM)" goes to Done, as Caleb Koster asked (2026-12-31).
-- It is live since 2026-12-30 (pull request 1716). Its title, text and picture stay, and what people sent about it
-- stays with it, by its id. A database without the item gets nothing. Run again it changes nothing.
update ops.roadmap_items set
  state = 'done', done_at = coalesce(done_at, '2026-12-30T18:00:00Z'), updated_at = now(), updated_by = created_by
where id = '829047c6-4685-4bef-9743-39bccf52c7bf' and state = 'considering';
