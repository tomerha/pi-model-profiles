# pi-model-profiles

Keep work and personal sessions on the right provider. Pick a profile for a
new [Pi](https://pi.dev) session, or let the project directory choose the model.
Neither changes Pi's global defaults.

Install with `pi install git:github.com/tomerha/pi-model-profiles`.

## Profiles

Set `modelProfiles.profiles` in `~/.pi/agent/settings.json` using provider
names and model IDs from `pi --list-models`:

```json
{
  "modelProfiles": {
    "profiles": {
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
  }
}
```

Run `pi` to choose or `pi --profile work` to skip the picker. Escape cancels
startup. With profiles active, switching providers prompts for confirmation.
Declining restores the previous model.

## Directory overrides

To use the global `work` profile throughout `~/work`, put this in
`~/work/.pi/settings.json`:

```json
{
  "modelProfiles": { "defaultProfile": "work" }
}
```

Alternatively, specify a model directly without defining profiles:

```json
{
  "defaultProvider": "anthropic",
  "defaultModel": "claude-sonnet-5-5",
  "defaultThinkingLevel": "high"
}
```

The nearest directory with a profile or model wins. Don't combine
`modelProfiles.defaultProfile` with `defaultProvider` or `defaultModel` in
one file. Direct model rules inherit missing fields from Pi's global settings.

`defaultThinkingLevel` in the same directory or a closer one overrides the
thinking level. On its own, it doesn't skip the picker.

## Which model starts a new session?

1. A directory profile or model takes priority. A conflicting `--profile` stops startup.
2. Otherwise, `--profile` selects the named profile.
3. Otherwise, interactive sessions with profiles show the picker. Without
   profiles or in non-interactive mode, Pi chooses as usual.

Unknown profiles, unavailable models, and malformed settings stop startup
rather than silently selecting another provider.

## Resuming a session

By default, the extension leaves existing sessions alone, including provider
switches. To enable it on resume, set `modelProfiles.applyOnResume` to
`true` in `~/.pi/agent/settings.json`, alongside `profiles`.

Directory rules and `--profile` still take priority. Otherwise, the picker
opens only if the current provider and model ID match no profile. A match
preserves the session's thinking level.

## Development

With Node.js 24, run `npm ci`, then `npm run check`.
