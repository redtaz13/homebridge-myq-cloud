# MyQ for Homebridge (homebridge-myq-cloud)

A Homebridge platform plugin for Chamberlain and LiftMaster **MyQ** garage-door
openers, gate openers, and standalone MyQ lights — a TypeScript port of the MyQ
cloud client from [bvdcode/home-assistant-myq](https://github.com/bvdcode/home-assistant-myq)
(its `myqcloud` Python library). Not affiliated with The Chamberlain Group.

## What it does

- Discovers garage doors and gates on every MyQ account you can access and
  exposes them as HomeKit **GarageDoorOpener** accessories (open / close /
  opening / closing / stopped, obstruction from reported fault codes).
- Exposes standalone MyQ wall switches and remote lights as **Lightbulb**
  accessories (on/off).
- Polls the MyQ cloud every 2 minutes by default; after a command it polls
  again after 1s, then every 5s for up to a minute (same pattern as the
  Home Assistant integration).
- OAuth tokens refresh automatically and are persisted, so sign-in is a
  one-time step.

Not ported (yet): cameras / Video Keypad, push notifications, door history,
opener settings (vacation mode, lamp timers). Doors and lights do not depend
on them.

## Sign-in (one time)

MyQ sign-in can require an email/SMS verification code, and sometimes a
browser-based flow when a Cloudflare challenge interrupts automatic sign-in.
Homebridge has no interactive UI for that, so this package ships a small
terminal sign-in tool — the same two flows the Home Assistant integration
offers:

```sh
npx homebridge-myq-auth
```

1. **Automatic** — enter your MyQ email and password, choose email or SMS,
   then enter the six-digit code when it arrives.
2. **Browser** — the tool prints a MyQ sign-in address. Open it in Chrome with
   DevTools' Network tab open (Preserve log on), sign in, then copy the
   `com.myqops://android?...` callback address from the last redirect's
   Location header and paste it back within 10 minutes. Keep that address
   private; it contains a sign-in code.

Tokens are saved to `~/.homebridge/myq-tokens.json` (mode 0600) — or pass
`--tokens-file /path/to/file`. The password is never saved.

As a fallback, you can put `email` and `password` in the plugin config; that
only works when MyQ signs the account in without a verification step.

## Install

From this repository (same pattern as a git-installed Homebridge plugin):

```sh
npm install -g github:redtaz13/homebridge-myq-cloud
```

or add it through the Homebridge UI's "install from GitHub" / custom plugin
path, then add the platform to your config:

```json
{
  "platforms": [
    {
      "platform": "MyQCloud",
      "name": "MyQ"
    }
  ]
}
```

### Config options

| Option | Default | Notes |
|---|---|---|
| `tokensFile` | `myq-tokens.json` in the Homebridge storage folder | Where the sign-in tool's tokens live. |
| `pollingInterval` | `120` (seconds, min 30) | Cloud polling cadence. |
| `email` / `password` | — | Fallback sign-in only; see above. |
| `mfaMethod` | `email` | `email` or `sms`, for the fallback sign-in. |

## Development

```sh
npm install
npm test   # builds, then runs unit tests against the ported auth/device logic
npm run build
```

Layout: `src/myq/` is the ported cloud client (auth, OAuth + Firebase App
Check token exchange, device discovery and commands), `src/platform.ts` /
`src/platformAccessory.ts` are the Homebridge side, `src/cli/auth.ts` is the
sign-in tool.

## Credits and license

Ported from `myqcloud` and `home-assistant-myq` by bvdcode (MIT). This port is
also MIT. MyQ, Chamberlain, and LiftMaster are trademarks of their respective
owners.
