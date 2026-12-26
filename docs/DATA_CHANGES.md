# Sending menu and setup data to the live server

Data you make on your computer (a new menu item, a price, a recipe, a table…)
can be sent to ONE live café through git. Nothing is applied by itself: after
the deploy, someone who may change the live data looks at what it would change
and confirms it.

Changes to the database's structure (new tables, new columns) are not data:
they go as Drizzle migrations (`backend/drizzle/`), which every deploy already
runs first.

## Steps

1. **Make the changes on your computer**, in the café with the **same name** as
   on the live server (for example "Fikre Kunspagna"), in a branch with the same
   name as the live one.
   Best: start from a copy of the live database (see "Copy live data" below), so
   renames are recognised too.

2. **Export them** (from `backend/`):

   ```
   node scripts/data-changes.js export --business "Fikre Kunspagna" --since "2026-12-20"
   ```

   - `--since` = what changed on or after that time. Next time you can leave it
     out: it then takes everything since your last export for that café.
   - `--all` = the café's whole menu and setup (first time).
   - `--to "Live name"` if the café is named differently on your computer.
   - `--branch "Main"` to send one branch only; `--map "Here=Live"` if a branch
     is named differently.
   - `--note "New juices"` to say what it is.

   It writes `backend/data-changes/<time>-<café>-<code>.json` and prints what is
   in it. If you run the app in Docker:

   ```
   docker compose exec backend node scripts/data-changes.js export --business "Fikre Kunspagna" --since 2026-12-20 --out /tmp
   docker compose cp backend:/tmp/<file name it printed> backend/data-changes/
   ```

3. **Commit and push** the file. Coolify deploys. Nothing changes yet; the
   backend's deploy log says:

   ```
   [data-changes] 1 data-change file(s) wait for a confirmation; nothing was applied:
   [data-changes]   20261226-...-fikre-kunspagna-ab12cd.json
   ```

4. **Confirm it on the server** (Coolify: backend → Terminal). First look:

   ```
   node scripts/data-changes.js check
   ```

   ```
   [data-changes] ...json: would change "Fikre Kunspagna": menu_items: 2 added, 1 updated, 40 same
   ```

   Saves nothing. If it is right:

   ```
   node scripts/data-changes.js apply --yes
   ```

   If it is wrong, or it says `NOT applied, nothing changed: <the reason>`,
   don't apply it: fix it on the computer, delete that file from git and push
   a **new** export.

5. See what a server has applied: `node scripts/data-changes.js status`.

## What is sent

Menu sections and departments, menu items, item photos, stores, stock items
and their links, recipes and recipe lines, tables (number and name), suppliers,
payment and delivery methods, couriers, credit customers (not their balance),
the café's colour and logo.

**Never sent:** orders, payments, stock amounts, staff and logins, settings,
printers, Telegram, anything that happens live. A table's QR code, waiter and
status, and a credit customer's balance stay as they are on the server.

## The safety rules

- **One café per file, found by name.** Only that café's rows are read and
  written. If the name matches no café on the server, the file waits (it is
  tried again on the next deploy). If a row's id belongs to another café on the
  server, the whole file stops.
- **Matching.** A row is found by its id (when your database is a copy of the
  live one), otherwise by its name: menu item = name + section + department,
  section = slug, stock item = name, recipe = its menu item, table = number.
  If the server has two that match, the file stops: it never guesses.
- **An edited thing must exist.** Something made before `--since` and only
  edited on your computer is never added as new; if the server lacks it, the
  file stops.
- **Nothing is deleted.** Deleting on your computer does not delete on the
  server. Turn the item off (not available) instead, and that is sent.
- **A person confirms.** A push alone changes no data on the server; only
  `apply --yes` in the server's terminal does.
- **All or nothing.** Each file is one transaction, recorded in
  `data_changes.applied`, so it runs once per server. Two people applying at
  once can't both apply it.
- **Don't edit a pushed file.** A file changed after it was applied is not
  applied again: export a new one.
- **Automatic (not recommended for live servers):** `DATA_CHANGES_AUTO_APPLY=true`
  on the backend in Coolify applies new files at every deploy without asking.

The tills pick the changes up by themselves (they refresh the menu, tables,
recipes, payment methods and credit customers every 20 seconds).

## Copy live data to your computer

So ids match and renames are recognised, start from the live data:

```
# on the server
docker exec <live db container> pg_dump -U postgres -d postgres -Fc > live.dump
# on your computer, into an EMPTY local database, before the backend starts
docker exec -i <local db container> pg_restore -U postgres -d qr_cafe --no-owner --no-privileges < live.dump
```

The live data has real customers' details: keep the copy private, and don't
take payments or send Telegram messages from it.

## For developers

`backend/scripts/data-changes.js` (`TABLES` at the top). A new table can only
be carried once it is added there with its `key` (how to find a row by name)
and `refs` (its columns that hold another row's id); export refuses a table
with an id column it does not know. Tests: `backend/test/data-changes.e2e.spec.ts`.
