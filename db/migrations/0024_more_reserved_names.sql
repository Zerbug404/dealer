-- 0024 More reserved store addresses (docs/decisions/0003; needs approval for dealer-dev)
--
-- Stores now open at dealer.lk/{store}, so an address such as dealer.lk/verify could
-- pass for DEALER itself. These words join the list from 0003; the first line of words
-- could be used to trick people, the second is for pages DEALER may add. The same list
-- is in src/lib/reserved-slugs.ts. Businesses that exist keep their address.
insert into app.reserved_slugs (slug) values
  ('payment'), ('payments'), ('pay'), ('verify'), ('verification'), ('password'), ('reset'),
  ('secure'), ('oauth'), ('trust'), ('safety'), ('abuse'), ('report'), ('administrator'),
  ('moderator'), ('system'), ('root'),
  ('search'), ('notifications'), ('marketplace'), ('jobs'), ('press'), ('faq'), ('features'),
  ('plans'), ('partners')
on conflict do nothing;
