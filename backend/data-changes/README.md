# Data changes

Menu and setup data made on a computer, sent to the live server through git.
Each `.json` file here is for the one café it names. On the server it waits
until someone confirms it (`node scripts/data-changes.js check`, then
`apply --yes`), and it is applied once. See `scripts/data-changes.js`
and `docs/DATA_CHANGES.md`.

Do not edit a file after it has been pushed: make a new one.
