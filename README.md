# Blocklings

Bots that stay. Blocklings gives [Pi Roam](https://github.com/earendil-works/pi) a Bots section beside Coding: each bot
is one block with a name, one endless chat, its own memory, its own routines and its own computer.

![The Bots section](docs/images/bots.png)

## What a bot has

- **One chat that never ends.** When it gets long (256K tokens unless you change it), the bot saves what matters and
  goes on from its own note. You keep the whole chat, and the bot can search it.
- **A memory you can read.** Plain Markdown in `~/Blocklings`, sorted into folders that say how they are used. The bot
  keeps it by itself. Only a change to who it is (`soul.md`) needs your OK.
- **Your terminal.** Commands and files work on your machine, in a folder of the bot's, as in any Pi Roam conversation.
  It can reach the rest of your files too.
- **A computer of its own**, for what needs a screen. A small Linux desktop with a browser, in a virtual machine, made
  the first time the bot needs it. Watch it, take over, hand it back, from a phone too. It sleeps when
  idle and keeps its files and sign-ins.
- **Routines.** On a schedule, when an address is called, when something happens in a connected app, or when another bot
  finishes. They run in the background. The bot writes to you only when something is worth telling.
- **Group chats** of two to six bots.

## Your subscriptions

Bots can think with a plan you already pay for. Open **Connectors**, press **Connect**, sign in on the maker's page.

| | How it runs |
| --- | --- |
| ChatGPT | Pi Roam signs in to OpenAI and asks its models itself |
| Grok | Pi Roam signs in to xAI and asks its models itself |
| Claude | Claude Code, signed in as you, on the machine Pi Roam is on |
| Google | the Antigravity CLI, signed in as you, on the machine Pi Roam is on |

A bot is the same bot on any of them: same chat, memory, computer, routines, helpers, approvals and group chats, and you
can switch it in the middle of a chat. For Claude and Google, Connect installs the program with its maker's own installer
if it isn't there. Blocklings never sees or stores those sign-ins; the program keeps them.

- A plan is for one person. Don't let others use bots that run on yours.
- Read the makers' terms: [Claude Code](https://code.claude.com/docs/en/legal-and-compliance),
  [Antigravity](https://antigravity.google/terms). Limits are your plan's, and bots with routines use them too.
- Both programs keep their own copy of a bot's chat in their usual folders (`~/.claude`, `~/.gemini`).
- Any other model Pi Roam knows, by API key or running locally, works as before.

## Connectors

Press **Connect**, sign in on the app's own page, choose which bots may use it. Everything runs on your machine; there
is no service in between.

![Connectors](docs/images/connectors.png)

Gmail, Google Calendar and Google Drive need one setup of your own in Google Cloud first; the page walks you through it.
GitHub makes your own GitHub App in one click. Agent Reach is installed on the bot's computer. Any other MCP server can
be added by its address.

Reading and drafting is free. Sending, posting, sharing and deleting ask you first, with **Always allow** per bot and
action. Paying always asks. A secret you add is never shown to a bot: its computer gets a stand-in, swapped for the real
value only on the way to the sites you named.

## Install

You need Pi Roam 1.10 or newer.

```sh
pi-roam plugin install git:github.com/Shixuuu/blocklings
```

Then open Pi Roam and choose **Bots** on Home.

| | Bots | Bot computers |
| --- | --- | --- |
| Linux | yes | yes, with hardware virtualization (`/dev/kvm`) |
| Mac with Apple silicon | yes | built in, not tested yet |
| Windows, Intel Mac | yes | not yet |

A computer that is on takes up to 3 GB of memory; two may be on at once unless you change it. The first one downloads
its system, about a minute or two on a fast connection.

## Where things are

| | |
| --- | --- |
| Bots' memory | `~/Blocklings` (or `BLOCKLINGS_HOME`) |
| Computers and their engine | `~/.local/share/blocklings`, on a Mac `~/Library/Application Support/Blocklings` (or `BLOCKLINGS_DATA`) |
| Sign-ins and secrets | sealed in Pi Roam's own store; Claude's and Google's with their own programs |

Removing the plugin leaves the first two. Delete the folders to remove them too.

## Develop

```sh
npm install --ignore-scripts
npm run check
npm test
```

[docs/design.md](docs/design.md) says how it is built and why.

## Credits

The memory folder follows [ICM](https://arxiv.org/abs/2603.16021)'s way of using folder structure as the architecture.
Bot computers run on [smolvm](https://github.com/smol-machines/smolvm). Logos belong to their owners and only show which
app a connector is for. Everything else is under the [MIT licence](LICENSE).
