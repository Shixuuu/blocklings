# How Blocklings is built

Blocklings adds persistent bots to Pi Roam. It is one plugin, `shixu.blocklings`, built on Pi Roam's own sessions,
things, machines, requests, subagents and MCP servers. It replaces none of them.

## The pieces

| Piece | What it is in Pi Roam |
| --- | --- |
| Bots section | An app with a tile beside Coding on Home |
| Blocklings | One workspace (`home`) in Pi, holding every bot and every connected app |
| A bot | A workspace (`bot`) with a fixed `profile` thing, one main session and its background sessions |
| Chat | A real session, drawn by Pi Roam's own `SessionFrame` |
| Computer | A machine kind (`computer`) backed by a microVM; coding tools, Files and Terminals work on it natively |
| Helper | A native subagent |
| Approval, `soul.md` change | A native request, so it is in the Inbox |
| Connected app | A native MCP server thing in `home`, shown to the bots you choose |
| Subscription | A native model provider: Pi Roam's own for ChatGPT and Grok, a kind of the plugin's for Claude and Google |
| Routine | A row in the plugin's store, run by a loop on the server in the bot's background session |
| Space | A row in the store: a page in a sandboxed frame, its data kept new by a script or a routine |
| Inbox | Pi Roam's own requests, listed and answered with its own forms |
| Side chat | A further session of a bot's, with a row in the store until and after it is settled |
| Room | A row in the store: a view of what its bots, each in its one chat, write to each other and answer for it |

A bot's workspace is quiet: nothing from above reaches it unless Blocklings shows it. What is shown: model providers,
code mode, coding tools, context tools, subagents and This device. SSH hosts and your own MCP servers are not.

A bot's terminal and file tools are Pi Roam's own. They work on This device, in one of Pi Roam's scratch folders: one for
each bot, shared by its chat and routines. As in any conversation, a full path reaches the rest of your
files.

## Memory

Memory is an ICM workspace of plain Markdown on your machine (`~/Blocklings`), outside every bot's computer. The folder
structure is the memory system: a numbered sequence turns the day into lasting knowledge, shelves keep it, and catalogs
point at it. From Muse it takes the standing files, the claim-level day log, detail files a summary points to, and
watermarks kept per goal.

    Blocklings/
      AGENTS.md               catalog: what is where
      _shared/user.md         what every bot knows about you
      _shared/memory-rules.md how memory is written (one home per fact, source on every claim)
      _templates/             day, topic, person, decision and goal, copied for each new one
      bots/tess/
        AGENTS.md             catalog: where am I, where do I go for this task
        soul.md               factory: who the bot is; a change needs your approval
        memory.md             catalog of what matters most: one line per fact, linking to its home
        01_capture/           CONTEXT.md; one log per day, append only
        02_distil/            CONTEXT.md; output/<day>.md says what moved where; check.md passes or stops it
        library/              CONTEXT.md; topics/ people/ decisions/ and a generated _index.md
        goals/<goal>/         CONTEXT.md (inputs, process, outputs, check), log.md, _state.json (watermarks)

- **Context layers.** Always in the prompt: `AGENTS.md`, `soul.md`, `user.md` and `memory.md`, about 4,000 tokens at
  most. Everything else is opened when a task needs it.
- **Capture** happens during the chat with one tool. **Distil** runs in the background once a day (from 03:00) for past
  days when something was captured; memory from the current chat is filed inside the condense turn itself. Its check is
  code: links resolve, sizes hold, every library note names a source.
- **Map.** Notes link to each other, and `map_memory` reads those links as a graph (`memory-map.ts`): for one note, what
  it links to, what links to it and one step further; for the whole library, the most linked notes and the ones nothing
  links to. It returns paths and titles, not text, so a bot opens only the notes it needs.
- **What guards it.** The memory tools hold these rules in code. A bot's terminal reaches the folder as any of your files;
  that it leaves it to the memory tools is an instruction, not a lock.
- **Cache.** The standing files are read when a context starts and stay as they were read. Later changes are appended to
  the chat, never edited into the start, so the provider's cache stays valid until the chat condenses.
- **Condensing.** When an answer reaches the limit (256K by default, never more than the model holds) the bot gets one
  turn to save what matters and write its own handoff note, while the cache is warm. If it doesn't, Pi Roam's own
  condensing takes over a step later. The transcript stays, and the bot can search it. **Start fresh** is the same on
  demand; a bot that only answers is asked once more.

## Moments

Two things in a bot's chat show as one quiet line, as Pi Roam marks a handoff, with a small scene in pixels; a press opens
the whole of it (`moments.tsx`).

- **Saved to memory** is the card of `remember` and `write_memory` (`memory-card.tsx`), a row of its own in place of a step.
  A script's calls keep their arguments cut short, so these tools name what they saved as their `subject`; a long file is
  read again from the memory folder, and the sheet says that it is the file as it is now.
- **A message from another bot** is drawn by Pi Roam itself, which offers no card for it. `bot-letters.tsx` puts a letter
  behind each such message and a style hides the message. If Pi Roam ever draws them differently, they show plain.

The brain and the letter are 12 pixels high, as a block of two rows, and drawn on its pixels, so they look like one set.
The scene plays three times once it is on the screen, and stands still where playful animations are off.

**A routine run** leaves a line of the same kind in the main chat (`run-line.tsx`), an entry the model never reads, so it
wakes no one. An event (a webhook, another bot finishing, a watched app, a phone notification) is a **hook**: a blue bolt.
No trigger is a heartbeat's own, so a routine on the clock is a **heartbeat** (a red heart) when it is named as one
(heartbeat, watchdog, health check, keep-alive) or comes round at least hourly, and else an **automation** (an amber
clock). Filing memory leaves none. Runs with nothing between them are one line with a ×N, which opens all of them by
time; a streak keeps its newest 30.

## Chief

A Chief is a bot that reaches and manages all the others (`chief.ts`).

- **Who is one** is a row in a table of its own, written by `Hub.setChief`, which the owner's page alone calls. No tool, bot
  setting or patch of a bot's row holds it, so no bot can make itself or another one Chief.
- **Writing** is Pi Roam's agent to agent. With a Chief there, every bot is shown the bots' network and its main chat takes
  messages; whom a bot may name stays checked at the call: a Chief all, the others a Chief and those they share a group
  chat with. A bot made later is in from its start.
- **Where it shows.** A message lies in the Chief's chat as a step and in the other bot's under the Chief's name, nowhere
  else; between two bots of one group chat it shows there, as any does. The other bot sees what it was sent, not the
  Chief's chat. The Chief may read its newest answers and its memory.
- **Managing** has tools of its own (`chief-tools.ts`), asked for in a chat, not by a routine, which only looks. The server
  checks at each call that the caller is still a Chief.
- **What stays the person's.** Removing a bot, another bot's soul.md and giving one a connector wait for an OK, also where
  the Chief's settings let it act without asking. Whether a bot asks at all is no setting a Chief can change.

## Side chats

A bot has one main chat, and side chats for single matters (`sides.ts`): each a session in the bot's place, with the same
tools, memory and folder, which starts with the model the main chat thinks with. Settling one has two steps, each in a
session made for it and removed after. What the row says decides what comes next, so a restart goes on where it was.

1. **Summed up** by one fixed model, OpenCode Go's Hy4 on high, whatever the bots think with. It is found by the
   provider's own name, since other providers offer models of the same id. It gets the chat as text, with calls and results
   cut short, and may use no tool.
2. **Filed** by the bot, with the model its main chat thinks with now. It reads the summary, not the chat, decides what is
   worth keeping, and has its memory tools and nothing else: a page quoted in a chat can reach no more than that.

Then the session is archived and the row keeps what the bot said it kept. No other model steps in when Hy4 isn't there: the
chat stays open with the reason, and settling again begins with a new summary. A chat nobody wrote in is removed.

The roster's rows are pushed aside with a finger (`swipe.ts`); up and down stays the list's.

## Handing off

- Operating the desktop is code-enforced: those tools refuse the main conversation and work only for a helper.
- Every other handoff is the bot's judgement, taught by its standing instructions: about nine in ten questions it
  answers itself; long, parallel or many-step work goes to helpers while it stays free to talk.

## Subscriptions

ChatGPT and Grok are Pi Roam's own providers with its own OAuth. Claude and Google allow their plans only in their own
programs, so a bot on one of those is asked through Claude Code or the Antigravity CLI, unmodified, signed in by itself.

- **Pi Roam stays in charge.** The program runs its own loop, but Pi Roam sees single answers (`plan-runs.ts`). The
  bot's tools are offered to it over MCP on a loopback address with a key per run (`plan-tools.ts`). A tool call ends
  Pi Roam's answer; Pi Roam runs the tool with its own approvals; its next request carries the result to the call that
  still waits. The program's own tools are off, but for one with which Antigravity opens a picture it is handed. So
  everything a bot has works without knowing about the program.
- **Which process goes on** is decided by prints, a hash chain over the chat's messages (`plan-chat.ts`): the process
  that has seen exactly this chat; else the program's kept session of its longest known start; else a new session, told
  the chat as a transcript. That is how a restart, another model in between, Start fresh and an edited chat all work.
- **A switch in the middle of a chat** carries the instructions, the tools and the chat: words, calls, results, the
  newest ten pictures, and long results whole up to 200,000 characters together, newest first. What the other model
  thought to itself is never carried. Going back resumes the program's own session and tells it only what it missed.
- **Antigravity records its tools with a conversation** and ignores a changed address when it goes on with one. It gets
  a small stdio bridge instead, which reads the current address each time it starts.
- **Sign-in** is a run of the program's own sign-in command (`plans.ts`). The page opens its link and passes the code
  back. No token is read, kept or sent by the plugin.
- A provider is made under a fixed key, so bots have their model back when a plan is connected again.

## Usage limits

`usage.ts` asks each model provider the bots have. Claude Code answers `get_usage` before any question of a model, and
`agy usage --json` prints Antigravity's; neither costs anything. ChatGPT, Grok and OpenCode Go are asked at the addresses
their makers' own programs use, which are not documented and may change: each answer is read leniently, and one that says
nothing makes a provider "silent", never full or empty. The sign-in comes from Pi Roam's `authorize` for the one request, goes
to that maker alone, and is neither kept nor logged. An answer is good for four minutes.

## Spaces

A row for what a space is, another for its page, its data and what the person's presses kept (`spaces.ts`). Page and data
are apart, so new data is no new page.

- **Up to date.** A script runs in bash on this machine, as the bot's own terminal does, in a folder of the space's; what it
  prints is the data. It is for what needs no model. What does, or a connected app with its approvals, is a routine that
  writes the data itself. One that fails keeps the data it had and says why.
- **The page is another program.** It is served from a route of its own with a sandbox policy, so its origin is opaque: no
  sign-in, storage or call of Pi's. A frame carries no sign-in either, so its address has a ticket, good for one load.
  `space-frame.ts` puts a small style kit and `space` (data in, saved keys and Refresh out) in front of the bot's HTML; the
  view takes messages from its own frame alone.
- **One page, two sizes.** The gallery and the phone's widget show the page itself, told its size, not a second design.

## Tasks and Goals

Rows of their own (`tasks/book.ts`), apart from the store, and a remote of their own for the page (`tasks/contract.ts`), so
nothing the hub sends grew. The rules of where a task stands are plain functions (`tasks/model.ts`).

- **One active task for each bot.** A new one takes the place; one that ends, or waits for a time, has the next come up. One
  that waits for the person stays in sight and leaves the place free. What a person puts down stays down.
- **Bots keep it** with six tools. A bot changes its own tasks, a Chief all. It says what it did, the server says when. A step
  ends a wait unless the wait is said anew, so no row says "needs you" while work goes on.
- **Going on by itself** (`tasks/follow.ts`) is a run without a routine, as a notification's is: at the time the bot named, in
  its background session, told the task and its note, as that session sees no chat. It is no OK for anything.
- **Looks** (`lookAtOne`) are for what no time was named for: a task that came up while its bot was free, or stood still for 30
  minutes, then an hour, and so on up to a day. Only a bot that hasn't worked for ten minutes looks, one at a time over all
  bots, 12 times a day each. The run is told what the bot said last in its chat and is to keep the board true rather than to
  begin something large. Five looks without a step make it wait for the person.
- **Goals** are looked at in the same way when a bot has no such task (`goalDue`): a day after one was made, then once nothing
  was logged and no task for it moved for a week. One run covers all of a bot's goals, once a day at most, and is to do
  something of use rather than remind. A goal nobody was named for is the Chief's. When the bot last looked is read from
  its runs, so nothing more is stored.
- **Reminders** go to a bot as remarks beside its next tool result (`BoardNews`): that the person took its task away, or that
  its fifth call belongs to nothing on the board. That costs no run of its own.
- **What keeps it going** (`tasks/drivers.ts`) is read from the task and its routines each time, never stored. A routine is linked
  from the task's side. What its runs say of the task adds to it and ends none of its waits.
- **Undo** is the server's: it keeps the rows as they were for a minute under a token. Undoing puts back where a task stood,
  takes out the step the press wrote down and keeps what the bot did meanwhile. A press is kept at once; only the row takes
  its time to go.
- **The figures** (`tasks/scene.ts`) are drawn in code, twelve steps a second on one clock for the page, and only while they are
  on the screen. What a bot does comes from the tool it uses, told from its worker and never stored.
- **The widget** is a page like a space's, made on the server from the same drawing code as still SVG, under the ids `tasks` and
  `goals` among the spaces. So the app needs no change.

## What works by itself

Every run that nobody began (`routines.ts`) goes by one list of models (`auto/chain.ts`), whatever its bot talks with.

- **Retries.** Pi asks a provider again three times within seconds. When it still fails, `auto/run.ts` has the next model go on
  in the same session, told not to repeat what stands above. After the last one it rests three minutes and goes round once
  more, without those whose limit is empty or whose sign-in was refused. Then the run is failed, with the provider's words.
- **One routine's own.** A routine may have a model it begins with (`routineModels`, a document of its own); the list goes on
  after it. A model no provider offers any more is left out of both, and one run that can't begin holds up no other bot's.
- **Passed over.** A provider that failed is skipped by the runs of the next 15 minutes, an hour with an empty limit.
- **Never silently dearer.** With no provider of the list left a run fails; it doesn't take the bot's own model.
- **Only the person sets it**, on a remote of its own (`auto/contract.ts`). No bot's tool does.

## Shown in the chat

`show_in_chat` takes a file on this machine or a page of the bot's own (`visuals.ts`), and the chat draws the call itself
(`visual-card.tsx`). `check_shown` tells the bot whether it was opened yet and what went wrong in it.

- **A copy is kept**, in the plugin's data folder, so the chat stays as it was when the file changes. It goes with its bot.
- **Read by ticket.** A picture, a player and a frame carry no sign-in, so the signed-in card asks for an address, good for
  a day: a video asks for its next piece whenever it is played on.
- **A page is another program**, sandboxed as a space's is (`visual-frame.ts`). It has no `space`, keeps nothing, and runs
  only while it is near the screen.
- **No 3D.** Nothing here sets a scene up. Flowcharts are `mermaid` blocks, which Pi Roam draws.

## The phone's connectors

- **A key of their own** (`keyed.ts`). It is made as the widgets' is and lasts as long, but neither opens what the other
  does: a widget's key can't write, and this one reads nothing back.
- **The app does the work.** The page starts it and shows how it stands (`phone/app.ts`). No notification and no health
  data passes through the page. Filters run on the phone, before anything is kept.
- **Sent until taken.** Each row has an id and is written whole, so sending twice does no harm. The phone deletes a
  notification once Pi answered 200. 401 and 409 stop it, 5xx and no answer are tried again, and a batch refused for any
  other reason is halved until the bad row is alone.
- **Health Connect**: a token for changes first, then the last 30 days, then changes only. A stretch sent anew replaces
  what was there. Steps, distance and energy are day totals of Health Connect's own, which doesn't count a phone and a
  watch twice; a day left with none is sent as 0 and dropped.
- **They only read**, so there is nothing for them to ask about first, and they aren't listed under "In each connector".
  What guards the data is the switch for each bot, checked again on the server at every call.
- **Waking a bot** (`phone/wake.ts`) is a run without a routine, in the bot's background session. Only rows that weren't
  there yet count, of apps a person switched on. It starts five seconds after the first, before other queued runs, and a
  minute after the bot's last one at the soonest; what comes meanwhile joins the run that waits. A run is kept longer than
  a notification may be, so it holds ids and reads the words only when it starts. Those are told as others' words, and
  the bot is to report, not to act on them. No bot waiting for another one's routines is set off by it.

## Widgets

- **Their key.** A widget is drawn with the app closed, so it can't use the page's sign-in. The signed-in page asks for a key
  (`widgets/contract.ts`) and hands it to the app. The server keeps its hash. It opens the few addresses of
  `widgets/serve.ts`, for an owner, while the sign-in it was made under lasts.
- **A space is a picture there.** Android widgets hold no web page. `SpacePictures.kt` lays the page out in a web view without
  a window, at the widget's size, in light and in dark, and draws it. The other two are the phone's own rows.
- **When they ask.** A job every fifteen minutes, as the app is left, at a press, and when Pi pushes a message without a
  notification (`widgets/news.ts`): at once for the Inbox, at most every five minutes for spaces, and only to a phone whose
  widgets asked within a day.

## Computers

- Debian with Xfce and Chromium in a smolvm microVM (KVM on Linux). Private networks, this machine included, are
  blocked. Made at first need, asleep after 30 idle minutes, at most two awake; the disk always stays.
- For what needs a screen, and for apps and secrets kept there; the bot's own terminal isn't on it. `computer_run` runs a
  command there. The desktop starts when the screen is first used: without it a computer takes about 200 MB, with it
  about 500 MB, with the browser about 1 GB.
- Pi Roam's `pi-env` daemon runs inside through `smolvm machine exec -i`, so nothing listens on a port.
- The screen is a VNC server on a Unix socket, relayed over a signed-in WebSocket of the plugin.
- Where fingers come first (`pointer: coarse`), the panel covers the page while a person has the computer
  (`touch-controls.tsx`). What fingers mean is worked out in `touch.ts`, where the picture lies in `zoom.ts`, both without
  a page. A phone's keyboard tells of no keys, so a hidden field takes the text and what changed in it is typed
  (`typing.ts`). The screen says where its mouse is only once it moves, so opening it asks for that first.
- A person who takes over holds a lease. While it is held every desktop tool answers that a person has control, also
  after the window closed, until Hand back.
- A bot's sessions reach its computer over a connection made at the first command, so a chat that needs none wakes none.

## Apps

- The catalogue is data (`catalog.ts`): nothing is tied to one person's setup.
- Services that register clients by themselves connect with Pi Roam's own MCP sign-in.
- GitHub: the plugin makes the person's own GitHub App from a manifest, so there is nothing to copy.
- Google: the person makes a personal OAuth client once, guided, then signs in.
- Tokens stay in Pi Roam's vault. Requests to GitHub and Google leave through a relay on the server that adds them.
- **What comes by itself** (`imports.ts`, `machine.ts`). A look when the server starts and at each opening of the page,
  one at a time. `gh auth token` and Hugging Face's token are bearer tokens those services' MCP endpoints take, so they are
  sealed beside the other sign-ins and leave through the same relay. The machine is asked again every ten minutes while
  one is used, as a Hugging Face sign-in runs out and any can be revoked. OAuth sign-ins of other programs belong to those
  programs' clients and are left alone.
- **Agent Reach stays on the machine.** Its sign-ins are cookies, and the engine of the bots' computers puts secrets into
  no cookie header, so taking them there would show them to the bot. Bots run the one on This device instead.
- **Composio** (`composio.ts`). Its MCP address (`connect.composio.dev/mcp`) refuses the key its command line program
  keeps: it takes an OAuth sign-in or a consumer key. The per-session addresses that take the program's key would need it
  in a header Pi's MCP client can't send, and it opens the whole organization. So the program only tells what is connected
  (`composio connections list`), the plugin never reads its key, and the person signs the connector in once. The page gets
  each app's name, logo and status; ids and aliases of accounts are dropped as they are read. Logos come from Composio's
  public address of them, fetched by the server and shown as pictures.
- **Actions behind one tool.** Composio runs every app's actions through `COMPOSIO_MULTI_EXECUTE_TOOL`, so its name says
  nothing. `approvals.ts` weighs each action in the call, and "Always allow" is kept for the action. Composio's remote
  shell and workbench, and a call that can't be read, ask as paying does.
- **A program of the person's own** (`ownServer` in `apps.ts`) is a native stdio server in `home`, made as the person, so Pi
  Roam's rule on who may use This device holds. Only the owner's page can add one; a bot's place shows nothing new by itself.
- **An MCP server of Pi's own** is listed by its id, not copied. Removing it from the list only hides it from the bots.
- **Removed stays removed.** Removing a connector keeps its name (or its server's id) in the `imports` document, which
  every look goes by. A row is added in one transaction that refuses a second of the same app or server.
- Reading is free. Sending, posting, sharing and deleting ask first, with "Always allow" per bot and action. Paying
  always asks.
- **One connector apart from the rest** (`approvalsFor`): what the person set for a bot in one connector goes before the
  bot's own setting. It has a table of its own that only the owner's page writes. The worker finds a call's connector by
  the id of the server that has the tool: a server renamed after another gets nothing of what was set for that one. Where
  a name fits no server or several, it asks if any connector of the bot's does.

## Links

Pi Roam in an app window of its own (`--app`) often has its own browser profile, without the person's sign-ins. There,
the Bots section asks the server to open outside links with the system's opener (`links-outside.ts`, `links.ts`): only
http and https, only when the page is on the server's own machine. If that fails, or in an ordinary tab, the browser opens
them as usual. Sign-ins come back by their `state`, so they finish in any browser.

## Secrets

A value is sealed with Pi Roam's key. A bot's computer gets a stand-in for it; the engine swaps in the real one on the
way to the sites the person named, and strikes it from what comes back. No page, model or file on that computer holds it.

A bot asks for one it lacks with `ask_secret`: a card in the chat and the Inbox with a field of its own. The page saves what
is typed straight to the hub, and the card's answer says only whether it was saved, so the value is in no request, no chat and
no context. A name or site that couldn't be saved is refused before the person is asked. This is for a bot's computer alone,
not for a connector's key: an MCP server's address and arguments aren't sealed, so none may stand there.

## Questions

Everything a bot asks is a native request, so it is in the Inbox too. One asked in the bot's chat shows there; one from a
routine shows above the bot's composer, one asked while it works for a group chat above the group's too (`asking.tsx`).

## Routines

- Triggers: a schedule, a webhook, an event in a connected app, another bot finishing.
- A run happens in the bot's background session and ends with `finish`. With nothing to tell it is only logged. With
  something to tell, a note reaches the main chat, folded to one line, and the bot decides how to say it.
- Quiet hours hold news, except for a run the person started by hand. A schedule missed while Pi Roam was off runs once.

## Rooms

Two to six bots. A room is a view and holds no session: a bot has one chat, and does all its work there, whoever asked.
What passes between bots is Pi Roam's agent to agent (`network.ts`):

- One Agent to agent thing in the Blocklings place makes the bots a network apart from the person's other sessions. Only
  bots with a group chat are shown it. Their chats have an open inbox; without a group chat, and in the background
  session always, it takes replies alone.
- Pi Roam knows nothing of rooms, so a bot's worker refuses `send`, `answer` and `stop` to a bot it shares none with
  (`group-chats.ts`). `list` still names every bot's chat in the network.
- What the person writes goes to the chats of the bots they name, else to the lead's, drawn there with the room's name.
  The others hear it on top of the next message that reaches them from the room, from the person or from a bot.
- A `send` shows in the room before it goes, so nothing that comes of it is there first, and is taken back if it fails.
- There is no limit of rounds. Stop stops the bots at work for the room, not what one does for the person alone.

**Whose turn it is.** One chat takes words from three sides, so each run has a place it belongs to (`turns.ts`). The
worker reads what came into the run from the run's own entries; the server makes a place of it. Nothing of it lives in
memory alone, so a restart changes nothing.

| What came into the run | Its place | Its answer |
| --- | --- | --- |
| The person, in the bot's chat; a routine's news | the bot's chat | stays there |
| The person, in a room | that room | shown in the room too |
| A bot that asked | the room its message shows in | shown in the room too |
| A bot replying to what this one asked from its own chat (`own` on the message) | the bot's chat | stays there |

Of several, the newest that leads to a room counts. A bare "-" means there is nothing for the person.

    a member of a room:   not its turn --(a run for this room begins)--> its turn --(a run for elsewhere begins)--> not its turn
    what the room shows:  its turn and the chat works: "at work"; its turn and the chat failed: "got stuck"; else nothing

`turn` says only which place the newest run is for; whether it works or failed is Pi Roam's own word on the session. So a
bot that dies in the middle of a run leaves nothing behind that says it still works. A person's word in a room steers a
run for that room, and waits for the end of any other: one answer to both would show in the room what was asked alone.

Versions before gave each member a session of its own for each room. They are archived as the page opens, not removed.

## An update in the middle of an answer

Applying the plugin replaces the code that talks to a plan's program (`plan-runs.ts`), and with it the program. Whoever
waits for an answer is told the connection was lost, which Pi Roam takes for a passing failure: it asks again, now of the
new code, which goes on with the program's kept session.

## Bots making bots

`make-bot` and `remove-bot` are tools of a bot's own chat, not of routines: only where a person can ask for
it. A bot made in a room joins it if there is a place left. Removing is asked about like any other deleting, never with
"always allow", and no bot removes itself.

## Tailscale

One seeded thing in Pi (`tailscale/contract.ts`) that a person switches on; no agent can. A loop on the server
(`tailscale/tailnet.ts`) keeps Pi there: it uses the computer's running Tailscale, or runs one of its own without root
(`install.ts`), and tells its state as one phase the Settings draw. While it is on, its address joins Pi Roam's own hosts
and invite addresses. Tailscale without root hands the tailnet every port that listens on loopback, so it runs behind
Landlock (`confine.ts`), able to open TCP to Pi and to port 443 alone.

## Android app

`android/` is a native shell around Pi's page, so what anyone changes in Pi shows in the app at once. It speaks Pi Roam's
host bridge for insets, routes, appearance and sign-in. Every state of the app is one `Stage`, changed by one function.
The built app lies in `assets/pi.apk` and the server gives it out without a sign-in: a download carries none, and the app
holds nothing of any Pi's.

## iPhone app

A page on the Home Screen (`alerts/phone.ts`), since Apple lets no file be installed. Such an app has a storage of its own
and so isn't signed in: the page puts a one-time link in its own address and in its manifest's, which signs the app in
the first time it opens. `alerts/native.ts` takes browser habits away from it.

## Phones that fold

A page is laid out by the room it has (container queries), not by what device it is on: a foldable, a tablet, a split
view and a small window are the same case. Two things need to know more:

- `fold/fold.ts` says where a half-folded screen parts, from Chrome's viewport segments or, in the Android app, from
  `androidx.window`, which `Fold.kt` tells the page. `fold/here.ts` keeps it on the document (`data-fold`,
  `--fold-start`, `--fold-end`). Safari tells nothing of a fold. An open keyboard changes neither fold nor shape.
- A bot's computer has four layouts (`layOf`): the hands under the screen or beside it, or split at the crease.

What is open on the large screen stays open on the small one, so state never depends on the size: the CSS hides.

## Notifications

There is one sender, on the server, and it speaks Web Push (`alerts/webpush.ts`: RFC 8291 and 8292, with Node's own
crypto) to browsers, the iPhone app and the Android app alike. The Android app gets its address from Google's service
without a Firebase project, by UnifiedPush's embedded distributor. An address is good for the key it was made with only,
so the app registers anew under another name when Pi's key changes.

`alerts/follow.ts` watches Pi for each person who has a device, as that person, so nobody is told of what they may not
see. `alerts/news.ts` decides what is news: it waits a moment, drops what is being looked at (`Looking`, which each
visible page holds) or was read meanwhile, and sends `seen` to take back what was read elsewhere. The key is sealed by
Pi's own secrets. Addresses that aren't public HTTPS names are refused, so a device can't have the server call into the
network it is in.

## Movement

`motion/stage.ts` watches the page once for its whole life and moves what React has put in place; nothing is wrapped or
kept waiting, and no app or plugin has to know. `motion/moves.ts` decides each movement from where the part stands and
which way the person went. It leaves the transcript, terminals, editors and the canvas alone.
