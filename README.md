# pi-model-profiles

Keep work and personal sessions on the right provider. Pick a profile for a
new [Pi](https://pi.dev) session, or let the project directory choose the model.
Neither changes Pi's global defaults.

Install with `pi install git:github.com/tomerha/pi-model-profiles`.

## Profiles

Create `~/.pi/agent/model-profiles.json` using provider names and model IDs
from `pi --list-models`:

```json
{
  "work": {
    "provider": "anthropic",
    "model": "claude-sonnet-5-5",
    "thinking": "high"
  },
  "personal": {
    "provider": "openai-codex",
    "model": "gpt-6.3-astra",
    "thinking": "medium"
  }
}
```

Run `pi` to choose or `pi --profile work` to skip the picker. Escape cancels
startup. With profiles active, switching providers prompts for confirmation.
Declining restores the previous model.

## Directory overrides

Directory rules work without a profiles file. For example, put this in
`~/work/.pi/settings.json` to select a model throughout `~/work`:

```json
{
  "defaultProvider": "anthropic",
  "defaultModel": "claude-sonnet-5-5",
  "defaultThinkingLevel": "high"
}
```

The nearest `.pi/settings.json` containing any of these keys wins. Directory
model rules inherit missing fields from Pi's global settings. A rule with
only `defaultThinkingLevel` sets the level without skipping the picker.

## Which model starts a new session?

1. A directory model takes priority. A conflicting `--profile` stops startup.
2. Otherwise, `--profile` selects the named profile.
3. Otherwise, interactive sessions with profiles show the picker. Without
   profiles or in non-interactive mode, Pi chooses as usual.

Unknown profiles, unavailable models, and malformed settings stop startup
rather than silently selecting another provider.

## Resuming a session

By default, the extension leaves existing sessions alone, including provider
switches. To enable it on resume, add this to `~/.pi/agent/settings.json`:

```json
{
  "modelProfiles": { "applyOnResume": true }
}
```

Directory rules and `--profile` still take priority. Otherwise, the picker
opens only if the current provider and model ID match no profile. A match
preserves the session's thinking level.

## Development

With Node.js 24, run `npm ci`, then `npm run check`.
