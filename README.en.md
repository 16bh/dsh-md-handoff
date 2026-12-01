# dsh-md-handoff

[中文](README.md) · **English**

**Adds an "upload to" button to delivery cards in a DeepSeek Harness conversation.** When the model presents a file (md, markdown, html or htm by default), the card gains one more action: click it and the file's path is sent into the current session through a prompt you wrote — optionally naming a skill. Targets, prompts, and extensions are configurable, and a split button switches between several destinations.

![The card button and the settings page](screenshots/preview.png)

Try it online: <https://16bh.github.io/dsh-md-handoff/> — the test bench loads this repository's `client.js`, so the button and the settings page are the plugin's real code rendering; only path resolution and prompt sending are stubbed, so nothing you click reaches a session.

## The problem it solves

A Markdown file usually has a next step: publish it, ingest it into a knowledge base, open a PR, hand it to a teammate. Today that means copying the path and typing "run such-and-such skill on this file".

dsh-md-handoff moves that step onto the card, right where the file was delivered. **A skill is optional**: plenty of destinations only need a prompt (say, "turn {path} into a PR"), so a target can be pure instructions with no skill at all.

The button does not call anything directly: it composes the prompt and queues it as your own request in the current session, so the model performs the step normally. It saves a copy-paste, and does not bypass the model.

## What you get

- **A split button on the card**: every delivery card with a matching extension gets an extra "上传到" action with an upload icon, next to "open in app". The main part runs the default target; the chevron lists the rest, named as you configured them. Size, border, radius, hover and focus match the built-in "open" split button, and hints use the host Tooltip.
- **Multiple targets**: one file, several destinations. Each target carries its own prompt, with or without a skill.
- **Click = one real turn**: the rendered prompt is queued into the current session and the model executes it.
- **Remembers your pick**: choosing a target from the menu makes it the default, so the next click on the main part uses it.
- **Visible state**: "sending…" while in flight, a brief "sent" on success, "retry" with the error in the button tooltip on failure. No dialogs. The button carries `aria-label` and `aria-live`, so state changes are announced too.
- **Filtered by extension**: `md`, `markdown`, `html` and `htm` cards show it by default; to cover other types, edit the extension list — no code change.
- **Read-only on the session**: the plugin only reads the file path out of the session event; it never writes to the session or the file.

## Configuration

Settings → **上传到按钮**:

**Targets** (add as many as you like)

| Field | Meaning |
| --- | --- |
| Target name | The entry shown in the dropdown, and `{label}` in the default wording. Empty falls back to the skill name |
| Skill | **Optional.** When set, the prompt names the skill; when empty, the target is prompt-only |
| Prompt | Supports `{skill}`, `{label}`, `{path}`, `{name}`. Empty uses the default wording |

The button text is always "上传到"; target names only appear in the dropdown, matching the built-in "open" control.

The default wording also names the target:

- With a skill: `请使用 {skill} 技能把这个文件：{path} 上传到 {label}`
- Without one: `请把这个文件：{path} 上传到 {label}`

If a prompt mentions `{skill}` but no skill is set, the plugin falls back to the no-skill wording instead of sending a sentence with a hole in it.

**Global**

| Field | Default | Meaning |
| --- | --- | --- |
| Extensions | `md,markdown,html,htm` | Comma separated; cards for other files get no button |

Three targets for the same file, three destinations:

| Target name | Skill | Prompt |
| --- | --- | --- |
| Docs | `sync-docs` | empty (default wording) |
| Site | `publish-notes` | empty (default wording) |
| GitHub | *(empty)* | `Turn {path} into a pull request and open it.` |

**With no targets configured, no button appears on the cards.**

Settings live in the local browser storage (`localStorage` key `dsh-md-handoff.prefs`). They survive a reload and are not synced across machines. A pre-multi-target configuration (one skill plus a global template) is migrated into a single target automatically.

## How it works

Two halves:

- **Host** (`index.js`) registers one read-only route `/md-handoff/api/file`, open only to the local UI. The card action slot carries an authorized `present.open` URL (sessionId / seq / index) and no file path; the route resolves the `deliverables/presented` payload from the same session coordinates and returns the file path.
- **Client** (`client.js`) registers the button into the `deliverables.file.actions` slot, decides whether to render by extension and by whether any target exists, draws the dropdown with the `Menu` primitive when there are several targets, and queues the rendered prompt through `remote.session.prompt`.

Path resolution goes through the session query service, the same source the built-in "open in app" action uses, so the plugin gains no privilege the host does not already have.

## Install

### Manually

```bash
dsh plugin --profile desktop add link:/path/to/dsh-md-handoff
```

`dsh plugin add` also records the package in the profile's `dsh.profile.bundles`. The host half is live immediately; reload the UI (`⌘R`) or restart DSH so the client half loads. Then open Settings and add a target under the `上传到按钮` section (the section title is Chinese for now).

### From the plugin market

Once listed on **dsh-market**, install it from *Plugins → Plugin market* inside DSH.

## Known limits

- Only **delivery cards** (files passed to `present`) get the button; ordinary file reads and writes do not.
- The button sends **a real turn**: the session must be resumable and the model available; when a target names a skill, that skill must be in the session's skill catalog.
- Settings are **per browser**, not per session or per project.

## License

MIT
