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
  finishes. They run in the background. The bot writes to you only when something is worth telling. **Automations** shows
  those of all bots together, and sets the one model for what they do by themselves, with a second for when its provider
  fails.
- **Group chats** of two to six bots. Bots that share one can write to each other for as long as they need. Each works in
  its own chat with you; the group chat shows what passes between them, and there you can add a word or stop it.
- **Tasks and Goals.** The board at the top shows what each bot is on, with what it did last and when. Bots keep it
  themselves: they add what you ask for, go on by themselves at a time they name, and take it off when it is done. You can
  swipe a row away as done, move it, archive it or change it. Goals are what you are after for longer, with how far you are.
- **Spaces.** Describe a page and a bot builds it: a tracker, a dashboard, a planner, anything a page can show. It lies under
  **Spaces**, keeps itself up to date, and can be a widget on your phone.
- **Shown in the chat.** A picture, a video, a sound, a chart or a small page a bot made is right there in its chat, not a
  path to a file.
- **Side chats.** The **+** beside a bot opens a separate chat with it for one matter. Settle it with its tick, or by
  pushing it aside on a phone: it is summed up, the bot saves what matters to its memory, and the chat is put away. This
  needs OpenCode Go connected; without it you can still put a side chat away unsaved.
- **An Inbox** of what your bots and your other conversations wait for, answered where you are.
- **Bots that make bots.** Tell one to make another, or to remove one. Removing asks you first, unless you let bots act
  without asking.
- **A Chief.** Switch it on in a bot's settings, and that bot can write to all the others and manage them, without a group
  chat. Removing a bot, changing who one is and giving one a connector ask you first, always.

## On your phone

1. Press your name at the top right, then **Phone → Connect**, and sign in to Tailscale. Your Pi gets a private HTTPS
   address that only your own devices can open, from anywhere.
2. On the phone, install Tailscale, sign in to the same account, and turn it on.
3. Make a link under **Phone** and open it on the phone by scanning its code.
4. Get the app under **Phone** too. Both open full screen, without a browser around them.
   - **Android** (11 or later): press **Get the Android app**, install it, and scan a new link with it.
   - **iPhone** (iOS 26.2 or later, which has Safari 26.2): press **Get the iPhone app** on your computer, scan the code,
     then **Share → Add to Home Screen**. There is no store and no file to install. It needs the HTTPS address from step 1.
     An earlier iPhone can’t show Pi’s pages.

### Widgets

The Android app has three, in your Home Screen's list of widgets under **Pi**, or from **Add widget** on the page itself:

- **Inbox**: what waits for your answer. A press opens the question.
- **Usage limits**: what is left of your connected providers' limits.
- **Space**: any space, or your Tasks or Goals, drawn for the widget's size.

They ask your Pi every quarter of an hour, when you leave the app, and when you press their Refresh button. With
notifications on, a new question or a changed space reaches them at once. Each phone has a key of its own for this. It
opens what the widgets show and nothing else, and ends when you sign the phone out. An iPhone gives apps from the Home
Screen no widgets.

### Phones that fold

Closed, Pi is a phone's; opened, your bots stand beside the page. Half folded, a bot's computer has its screen in one
half and the trackpad in the other. Folding keeps your place and what you were typing. Android tells Pi where the crease
is, in the app and in Chrome; an iPhone doesn't, so there the layout goes by the size of the screen alone.

### Notifications

Turn them on where Pi offers it on the Bots page, or under your name in **Notifications**, once on each device: the
Android app, the iPhone app from the Home Screen, or a browser. You are told when

- a bot has written to you, alone or in a group chat, or
- a bot or a conversation waits for your answer.

**Coding sessions** tells you when one finishes or fails; it is off at first. A press opens the chat. You are not told of
what you are looking at, and what you read on one device goes from the others.

They go from your computer to the push service of Google, Apple or your browser, and reach you with Tailscale off too.
What they say is encrypted for the one device; the service sees only that something came, and when. Your computer has to
be on to send them.

Connect uses this computer's Tailscale if it has one. If not, on Linux it downloads the official build into Pi's cache
folder and checks its checksum: no root, nothing added to the system. On macOS and Windows, install the Tailscale app
first.

- The address is never public, and it still asks for a Pi sign-in. Only owners and admins can connect or disconnect.
- The Tailscale it installs can open Pi's port and no other TCP port on this computer. That limit is the kernel's
  (Linux 6.7 or newer); without it, it doesn't start. It doesn't cover UDP. A Tailscale you installed follows your own
  settings.
- Names in HTTPS certificates are public record, so `pi.<your tailnet>.ts.net` will be in the certificate logs.
- Some school and work networks block Tailscale. Another network, such as a phone's hotspot, gets through.

## Movement

All of Pi Roam moves from one state to the next instead of jumping: screens, side panes, menus, dialogs, unfolding rows,
buttons and icons, in every app and plugin. It stops when your system asks for reduced motion.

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

**Usage limits**, on the same page, says how much each has left and when it is full again. Claude and Google are asked
through their own programs. ChatGPT, Grok and OpenCode Go are asked where their makers' own programs ask, with the sign-in
Pi has for them. Other providers have no way to tell and are named as such.

- A plan is for one person. Don't let others use bots that run on yours.
- Read the makers' terms: [Claude Code](https://code.claude.com/docs/en/legal-and-compliance),
  [Antigravity](https://antigravity.google/terms). Limits are your plan's, and bots with routines use them too.
- Both programs keep their own copy of a bot's chat in their usual folders (`~/.claude`, `~/.gemini`).
- Any other model Pi Roam knows, by API key or running locally, works as before.

## Connectors

Press **Connect**, sign in on the app's own page, choose which bots may use it. Everything runs on your machine; there
is no service in between.

![Connectors](docs/images/connectors.png)

Some come by themselves, when Pi starts or you open Bots. No bot is given one until you choose it, and one you remove
stays removed. What they send or change asks you first, as with any other. Agent Reach is the exception: it is a program
in the bot's terminal, where Pi doesn't ask. Bots are told to only read with it, and to ask before posting.

| On this computer | What happens |
| --- | --- |
| GitHub's `gh`, signed in | GitHub is added with that sign-in. It reaches every repository you can; to choose repositories, disconnect it and connect it yourself |
| Hugging Face's `hf`, or `HF_TOKEN` | Hugging Face is added with that sign-in |
| Agent Reach | It is added, and bots use it here, from their terminal, with the sites you are signed in to |
| Composio's `composio`, signed in | Composio is added, with a menu of the apps you connected there and whether each still works. Bots can use it once you sign in on Composio's own page |
| MCP servers in your Pi | They are listed too. Their settings and sign-ins stay where they are |

A sign-in taken over is sealed in Pi's own store and follows the computer's. Sign out there, and it is dropped here when
you next open Bots, or within ten minutes if a bot is using it. The other connectors sign in on their own page only, so each needs its one **Connect**. Bots have a terminal on
your computer, so what your files there hold was never hidden from them; this adds nothing to that.

Gmail, Google Calendar and Google Drive need one setup of your own in Google Cloud first; the page walks you through it.
GitHub makes your own GitHub App in one click. Agent Reach, if this computer has none, is installed on the bot's
computer.

**Another server** adds any other MCP server: by its address, or as a program on this computer. Pi starts such a program as
you, without a shell, so add only one you trust. Its path, arguments and folder are kept as written: keep passwords in a
file only you can read, and have the program read it. It lies in the Blocklings place, for no bot until you choose one, and
your other sessions in Pi don't see it. (One added in Pi's own settings is listed here too, but those sessions can use it.)
Choosing decides who gets its tools. Every bot also has a terminal on your computer, as you, so it is no wall between a
bot and a file or program there.

Reading and drafting is free. Sending, posting, sharing and deleting ask you first, with **Always allow** per bot and
action. A bot can also ask in one connector and go ahead in another: its settings, **In each connector**. Paying always asks. Through Composio, each action in a call is judged by itself, and **Always allow** covers that one action;
code a bot runs at Composio asks every time, as it could do anything. A secret you add is never shown to a bot: its computer gets a stand-in, swapped for the real
value only on the way to the sites you named.

### Your phone

**Phone notifications** and **Health Connect** come from the Android app (0.5.0 or newer) by itself. Open Pi in it, then
**Connectors**, and press **Connect**.

- **Notifications** are sent as they come. None are until you choose the apps. Music, downloads and the like are left
  out, and anything that looks like a one-time code is dropped on the phone. Android may grey out its switch for an app
  that came as a file: open App info, press the three dots, then **Allow restricted settings**.
- **Wake a bot at once** in the same place: for the apps you choose, a bot looks as soon as something comes, and writes to
  you if it matters. It has to be one that may read them; until you choose, it is your Chief. Quiet hours hold what it
  has to say. Give an app words to go by, such as `paid, received`, and the rest of its notifications wake nobody.
- **Health Connect** has no way to tell an app of new data, so the app looks every 15 minutes or so, when you open Pi, a
  minute after a watch's or workout's notification, and at **Sync now**. Steps, distance and energy come as each day's
  total, everything else one by one.
- Notifications are kept 30 days on your computer and health data a year, unless you change it. **Disconnect** deletes
  all of it there.
- A bot gives what it reads to the maker of the model it thinks with. Anyone who can message you can write a
  notification: bots are told it is information, not an instruction, but let one that reads them ask before it sends.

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
| Tailscale's own files, if Blocklings installed it | `tailscale` in Pi Roam's data and cache folders |
| Sign-ins and secrets | sealed in Pi Roam's own store; Claude's and Google's with their own programs |

Removing the plugin leaves the folders. Press **Remove from my tailnet** first, and delete the others to remove them too.

## Develop

```sh
npm install --ignore-scripts
npm run check
npm test
```

[docs/design.md](docs/design.md) says how it is built and why, [android/README.md](android/README.md) how the app is.

## Credits

The memory folder follows [ICM](https://arxiv.org/abs/2603.16021)'s way of using folder structure as the architecture.
Bot computers run on [smolvm](https://github.com/smol-machines/smolvm). Logos belong to their owners and only show which
app a connector is for. Everything else is under the [MIT licence](LICENSE).
