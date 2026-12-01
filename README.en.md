# dsh-md-handoff

[中文](README.md) · **English**

**A configurable "hand off" button on every Markdown delivery card.** When the model delivers an `.md` artifact, the card grows one more action: click it and the file path goes to a skill you chose. The label, the skill, the extensions it applies to, and the prompt template are all configurable.

## Why

After a session produces a Markdown file there is usually one more step: upload it to aka, ingest it into a knowledge base, sync it somewhere. Today that means copying the path and typing "use such-and-such skill on this file".

dsh-md-handoff moves that step onto the card: the action shows up exactly where the file was delivered. The default is "upload to aka" with the `use-aka` skill, which is the author's daily workflow.

## What you get

- **A button on the card** — every Markdown delivery card gets one more action next to *Open in app*, with an upload icon.
- **A click sends one real turn** — the button renders a message out of your template and queues it into the current session as if you typed it; the model then invokes the skill normally. It saves a copy-paste, it does not bypass the model.
- **Visible state** — "Sending…" while in flight, "Sent" briefly after success, "Retry" plus the error in the tooltip on failure. No dialogs.
- **Filtered by extension** — `md` and `markdown` by default; other cards show no button.
- **Four settings** — label, skill, extensions, prompt template (supports `{skill}`, `{path}`, `{name}`).
- **Read-only on the session** — the plugin only reads the path of the card from the session log.

## Settings

*Settings → MD 托管按钮*:

| Field | Default | Meaning |
| --- | --- | --- |
| Label | `上传到 aka` | Text on the card button |
| Skill | `use-aka` | Skill name to hand the file to |
| Extensions | `md,markdown` | Comma separated; cards outside the list show no button |
| Prompt template | `请使用 {skill} 技能，把 {path} 这个 Markdown 文件托管到 aka。` | Supports `{skill}`, `{path}`, `{name}` |

Settings live in `localStorage` (`dsh-md-handoff.prefs`): they survive a reload and stay on this browser.

## How it works

- **Host half** (`index.js`) registers one loopback-only read route, `/md-handoff/api/file`. A delivery card's action slot carries only an authorized `present.open` URL (sessionId / seq / index) — no path. The route replays those coordinates through the session query service and returns the path of the presented file.
- **Client half** (`client.js`) contributes the button to `deliverables.file.actions`, decides by extension whether to render it, and sends the rendered prompt through `remote.session.prompt`.

The path resolution goes through the same session query service the built-in *Open in app* uses, so the plugin never gains more authority than the host already has.

## Install

```bash
dsh plugin --profile desktop add link:/path/to/dsh-md-handoff
```

`dsh plugin add` also records the package in the profile's `dsh.profile.bundles`. The host half is live immediately; reload the UI (`⌘R`) or restart DSH so the button shows up.

## Limitations

- Only **delivery cards** (files produced by `present`) get the button.
- The button sends a **real turn**: the session must be able to continue, a model must be available, and the skill must be in the session's skill catalog.
- Settings are **per browser**, not per session or per project.

## License

MIT
