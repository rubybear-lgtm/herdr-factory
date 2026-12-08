# Herdr reference for building the Factory mod

Copied from the Herdr app on 2026-12-07, so agents in the container (which can't see ~/.config/herdr-app) can build the mod.

- `../gpui-kit.d.ts`, `../jsconfig.json`: the UI and `herdr` module types the mod is written against.
- `herdr-skill.md`: `herdr-app --skill`, how mods drive the window and terminals.
- `herdr-commands.txt`: `herdr-app commands`, every command `run()` accepts (for example `terminal.open`).
- `linear-menu.example.js`, `linear-menu.actions.example.js`: another mod that shows a form and submits a job to the factory. Use it as the pattern for forms and menus.

The mod in `..` is installed by copying it to `~/.config/herdr-app/mods/factory`. Check it loads with `herdr-app check <folder>` (Mac only).
