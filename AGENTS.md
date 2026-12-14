# Notes for working in this repo

- **Agents draft; a person posts.** Never add code or prompts that post to, comment on, follow, like or DM from any social
  account, and never store social credentials here. Reddit especially: undisclosed bot activity and astroturfing get accounts
  and domains banned.
- **Only claims in `brand/claims.md` and facts in `product-facts.md` may appear in a draft.** Anything under "Not shipped /
  unconfirmed" in `product-facts.md` must not be promised. When a fact is missing, say so in the draft's `needs_before_posting`
  list instead of inventing it.
- **Keep personal details out of public text.** Public copy names only the app (WeatherPoint) and the publisher
  (TRIEAS APPS & MEDIA LLC). No personal name, phone number or street address, and no real user data of any kind.
- **Disclose.** A Reddit draft that mentions the app says the author made it. Never write a fake user testimonial, fake
  review, fake "I switched from X" story or a comment that pretends to be an unrelated person.
- **Output format** for every draft is `queue/_TEMPLATE.md`: one file per draft, `status: draft`, named
  `YYYY-MM-DD-<agent>-<slug>.md`. Never overwrite an existing draft; make a new file.
- **Prompts live in `agents/<name>/agent.md`.** Change behavior by editing that file, not by adding instructions elsewhere,
  so local Claude Code runs and the later cloud runner stay identical.
- **Cost:** agents use the cheapest model that does the job (Haiku to filter, Sonnet to draft), keep inputs small and read
  `product-facts.md` and `brand/` rather than the app repo.
- Commit messages are plain: a subject line and a short why. No generated-by or co-author trailers unless asked.
