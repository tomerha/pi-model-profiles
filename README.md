# pi-model-profiles

Choose a provider, model, and thinking level for a Pi session without changing
Pi's global defaults.

## Setup

Install the local checkout with `pi install /absolute/path/to/pi-model-profiles`.
Create `model-profiles.json` in Pi's agent directory (normally `~/.pi/agent`).
Use exact provider names and model IDs from `pi --list-models`.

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

## Start a session

- `pi` opens the picker. Escape cancels startup, including a prompt passed on the command line.
- `pi --profile work` or `pi --profile personal` skips the picker.
- A directory model takes precedence over both. A flag that names a different
  provider or model stops startup with an error.

Unknown profiles and unavailable selections stop startup instead of falling back.
The picker also opens for new and resumed interactive sessions. It marks the
provider of the last assistant reply. Reloading extensions does not open it.

When you switch providers, Pi reports the change after applying it. The extension
asks for confirmation and restores the previous model if you decline.
This guards interactive choices, not access to provider credentials.

Print, JSON, and RPC sessions do not prompt. Without a directory model or
`--profile`, they use Pi's normal model selection.

## Directory rules

The nearest `.pi/settings.json` with a provider, model, or thinking level wins.
The search starts in the working directory and stops at home or the filesystem
root. For example:

```json
{
  "defaultProvider": "anthropic",
  "defaultModel": "claude-sonnet-5-5",
  "defaultThinkingLevel": "high"
}
```

Set both provider and model to avoid ambiguity. A missing field in a directory
model rule uses the global setting. If no provider is set anywhere, the model ID
must match exactly one available model. A thinking-only rule sets the level
without bypassing the picker.

Without a profiles file, directory rules still apply and there is no picker.

## Development

Use Node.js 24 and run `npm ci`, then `npm run check` for type checking,
formatting, linting, and tests.
