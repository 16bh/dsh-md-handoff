# dsh-md-handoff

[中文](README.md) · **English**

**Adds a "hand off" button to every Markdown delivery card in a DeepSeek Harness conversation.** When the model presents an `md` file, the card gains one more action: click it and the file's path goes to the skill you configured. The label, the skill, the extensions it applies to, and the prompt template are all configurable.

![Settings page and the card button](screenshots/preview.png)

Try it online: <https://16bh.github.io/dsh-md-handoff/> — the test bench loads this repository's `client.js`, so the button and the settings page are the plugin's real code rendering; only path resolution and prompt sending are stubbed, so nothing you click reaches a session.

## The problem it solves

A Markdown file usually has a next step: publish it, ingest it into a knowledge base, hand it to a teammate. Today that means copying the path and typing "run such-and-such skill on this file".

dsh-md-handoff moves that step onto the card, right where the file was delivered. The button does not call the skill directly: it composes "which skill, which file" into a prompt and queues it as your own request in the current session, so the model performs the step normally. It saves a copy-paste, and does not bypass the model.

## What you get

- **A button on the card**: every Markdown delivery card gets an extra action with an upload icon, next to "open in app".
- **Click = one real turn**: the rendered prompt is queued into the current session; the model runs the configured skill on that file.
- **Visible state**: "sending…" while in flight, a brief "sent" on success, "retry" with the error in the button tooltip on failure. No dialogs.
- **Filtered by extension**: only `md` and `markdown` cards show it by default; other files never do.
- **Four settings**: skill, button label, extensions, prompt template (supports `{skill}`, `{path}`, `{name}`).
- **Read-only on the session**: the plugin only reads the file path out of the session event; it never writes to the session or the file.

## Configuration

Settings → **MD 托管按钮**:

| Field | Default | Meaning |
| --- | --- | --- |
| Skill | empty | Skill name to hand the file to. **While it is empty, no button appears** |
| Label | empty | Button text; empty falls back to the skill name |
| Extensions | `md,markdown` | Comma separated; cards for other files get no button |
| Prompt template | `请使用 {skill} 技能处理这个文件：{path}` | Supports `{skill}`, `{path}`, `{name}` |

Filling in the skill is the only required step after installing. For example, wiring it to a publishing flow:

- Skill: `publish-notes`
- Label: `Publish`
- Template: `Use {skill} to publish {path}.`

Settings live in the local browser storage (`localStorage` key `dsh-md-handoff.prefs`). They survive a reload and are not synced across machines.

## How it works

Two halves:

- **Host** (`index.js`) registers one read-only route `/md-handoff/api/file`, open only to the local UI. The card action slot carries an authorized `present.open` URL (sessionId / seq / index) and no file path; the route resolves the `deliverables/presented` payload from the same session coordinates and returns the file path.
- **Client** (`client.js`) registers the button into the `deliverables.file.actions` slot, decides whether to render by extension and by whether a skill is configured, and queues the rendered prompt through `remote.session.prompt`.

Path resolution goes through the session query service, the same source the built-in "open in app" action uses, so the plugin gains no privilege the host does not already have.

## Install

### Manually

```bash
dsh plugin --profile desktop add link:/path/to/dsh-md-handoff
```

`dsh plugin add` also records the package in the profile's `dsh.profile.bundles`. The host half is live immediately; reload the UI (`⌘R`) or restart DSH so the client half loads. Then open Settings and fill in the skill name under the `MD 托管按钮` section (the section title is Chinese for now).

### From the plugin market

Once listed on **dsh-market**, install it from *Plugins → Plugin market* inside DSH.

## Known limits

- Only **delivery cards** (files passed to `present`) get the button; ordinary file reads and writes do not.
- The button sends **a real turn**: the session must be resumable, the model available, and the skill present in the session's skill catalog.
- Settings are **per browser**, not per session or per project.

## License

MIT
