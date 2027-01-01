# Changelog

## [Unreleased]

### Added

- **Tasks**, at the top of the bots' list: what your bots are on, one row each, with the bot at work, the last thing it did
  in a sentence, and when. Bots put work there themselves when you ask for something, keep it up to date and take it off.
  Swipe right for done, left to move or archive, press to change it; each has an Undo. A bot can name a time to go on by
  itself, and does so in the background.
- Under each task stands what keeps it going, with the signs of the chat: a clock for a set time, a heart for a heartbeat or a
  check-in, a bolt for a hook, and when each is next. Bots link their routines to a task.
- What a bot needs from you can be answered on its task: tap it, write, send.
- **Open chat** on a task starts a reply: the task stands quoted in the message box, and you write below it.
- **Goals**, beside it: what you are after for longer, such as exercise, food or savings, with how far you are. Tell a bot, or
  add one yourself; swipe right to log progress.
- Bots look after your goals too: a day after you add one, then whenever nothing came to it for a week, its bot looks for the
  next useful step. One that nobody was named for is your Chief's.
- A routine can have a model of its own, on **Automations**. When that one fails, the models of every run go on.
- A bot that lacks a key for its computer asks for it on a card in the chat. What you type there goes straight to your secrets;
  the bot never sees it.
- Bots look after their tasks by themselves: a free bot takes up what came up or stands still, first after 30 minutes, then less
  often, one bot at a time and 12 times a day each at most. After five looks without a step it says it is stuck and asks. A
  task can also wait for another one, also another bot's. Close a task and its bot is told at once. Switch it off under
  **Automations**.
- **One model for everything bots do by themselves**, under **Automations**: routines, notifications that wake a bot, the nightly
  filing of memory and looks at tasks. It is DeepSeek V4.1 Flash 1214 on medium where OpenDesign or OpenCode Go is connected.
  When a provider fails, the other one goes on where it stopped. Your chats keep their own model.
- Both can be widgets on an Android phone, with the app you have: open **See all**, then **Add widget**.
- Dictated words can be changed before they go, in the Android app from 0.6.2: tap them, and the recording ends, the keyboard
  opens and nothing is sent until you press Send. **Copy**, beside Send, puts them on the clipboard instead.
- Dictation shows your first words sooner, in the Android app from 0.6.3: the speech model is loaded before you speak and
  stays ready while Pi is the phone's assistant or on the screen, the microphone button listens from the tap, and nothing is
  sent before the words were on the screen. The start of the first word is no longer lost while the model loads.
  **Dictation settings** tell how long the first words took last time.
- **Dictation** in the Android app, 0.6.1: hold the power button in any app, or press the microphone in a bot's chat, and
  speak. The words stand on the screen as you say them. When you stop, they go to a bot by themselves, without Pi being
  opened, and wait on the phone where there is no network. A bot with a microphone acts it out: tap or swipe it to send
  it to another one. Two looks, clear on the screen or a Dynamic Island fitted to the phone's camera and curves; a
  screenshot goes along if you switch that on. Speech is written down on the phone alone, by TinyASR or Cohere Transcribe
  2 Nano, which you download in the app.
- **Phone notifications** and **Health Connect** under Connectors: the Android app sends what the apps you pick show, and
  your sleep, steps, workouts and heart rate, straight to your Pi. No app of anyone else's is in between. Bots only read
  it, and only those you switch on. This needs the new app, 0.5.0; it installs over 0.4.0.
- **Wake a bot at once**, under Phone notifications: choose the apps that can't wait, such as your bank, and which bot looks
  the moment one of them shows something. Each app can have words it goes by. What comes together is one look, a bot is
  woken once a minute at most, and it writes to you only if it matters. This needs no newer app.
- A small pixel line in a bot's chat whenever it saves something to its memory: its block drops a piece into a brain. Press
  it to read all of what was saved.
- What another bot writes comes as a letter from that bot's block. Press it to read the whole message.
- **In each connector**, in a bot's settings: whether it asks first can be set for one connector alone, so a bot may go
  ahead in one and ask in another. Only you can change it, no bot and no Chief. Paying always asks.
- Automations, below Spaces: the routines of all your bots on one page, by when they are due, with how each went last and
  a log. Switch, run, change, delete and make them there.
- Another server under Connectors also takes a program on this computer that speaks MCP, by its path, with arguments and a
  folder. No bot can use it until you choose which.
- Chief: a switch in a bot's settings, off until you turn it on. A Chief can write to every bot without a group chat, read
  their answers and memory, stop them, and change their name, purpose, model, routines and group chats. It asks you
  before it removes a bot, changes who one is or gives one a connector, and no bot can make a Chief.
- The list of bots shows what was said last in each chat, side chats too, in place of what a bot is for.
- Side chats: press **+** beside a bot to talk to it about one matter apart from its main chat. They lie indented below the
  bot. Done with one, press its tick or push it aside: Hy4 of OpenCode Go sums it up, the bot saves what matters to its
  memory, and the chat is put away. If that fails, the chat stays and says why. The bot's **Memory** page lists what it
  kept of each.
- Bots show pictures, videos, sound, charts and small pages right in the chat, on the phone too. A press shows a picture
  or a page full screen; files can be saved. A bot sees what went wrong in a page it showed, and can mend it.
- **Get the Android app** is there inside the Android app too, for a newer one.
- Spaces: pages you describe and a bot builds, for anything a page can show. They keep themselves up to date by a script or
  a routine, have a Refresh button, and keep what you press in them.
- Widgets in the Android app: your Inbox, your providers' usage limits, and any space. They update by themselves and have a
  Refresh button. This needs the new app, 0.4.0; it is signed with a new key, so remove the old app before you install it.
- Inbox among your bots: everything that waits for you, answered there, with a count beside it.
- Usage limits under Connectors: what is left at each connected provider, and when it is full again.
- Connectors that come by themselves. When this computer is signed in to GitHub (`gh`) or Hugging Face (`hf`), or has
  Agent Reach, that connector is added without connecting it; so are the MCP servers your Pi has already. No bot gets one
  until you choose it, and what you remove stays removed.
- Composio under Connectors, with a menu of the apps you connected through it: each by its logo and name, and whether it
  is active, expired or failed. When this computer's `composio` program is signed in, the connector is added by itself;
  you sign in once in your browser before bots can use it. A bot asks for what it does in each app, not for Composio as
  a whole, and running code there asks every time.
- Notifications on your phone and in your browser: a bot wrote to you, or something waits for your answer. They come with
  Pi closed, a press opens the chat, and what you read on one device goes from the others. Turn them on from the Bots
  page or under **Notifications** in your settings.
- An iPhone app without a store or a file to install: your name → **Phone → Get the iPhone app**, scan the code, add
  it to the Home Screen.
- Open your Pi from anywhere: one press under your name → **Phone** puts it on your tailnet, and installs Tailscale if
  this computer has none.
- An Android app for your Pi, given out by the plugin under your name → **Phone**.
- Movement between states in all of Pi Roam: screens, side panes, menus, dialogs, unfolding rows, buttons and icons.
- Choose a bot's provider, model and effort when you make it.
- Tell a bot to make another bot or to remove one. Made from a group chat, the new bot joins it. Removing asks you first,
  unless you let bots act without asking.
- Bots can see how their notes link together (`map_memory`): what a note points to, what points to it, which notes
  nothing links to.
- Work a bot's computer from a phone: taking over fills the phone with its screen, a trackpad with left and right
  buttons, your phone's own keyboard, and keys for Esc, Tab, Ctrl, Alt and the arrows. Tap the screen to click there,
  press long for a right click, pinch to zoom.

### Changed

- A group chat is a view of its bots' own chats. What you say there, and what bots ask each other, is worked on in each
  bot's one chat, where it knows all you told it; the group shows what they write to each other and answer to it. What you
  ask a bot in its own chat stays there. The separate chats bots had for each group are archived. Going back to an
  earlier version of the plugin is not possible after this one has run.
- A bot hears what you said in a group chat, also when you said it to another, with the next message it gets from there.
- **Stop** in a group chat stops what its bots do for the group, not what they do for you in their own chats.
- Connecting Hugging Face by hand asks you to sign in. Before, it connected as nobody and never offered to.
- Bots that share a group chat reach each other over Pi Roam's own agent to agent, in the group and from their own chats.
  The group chat shows what they write to each other, and no longer pauses them after some rounds: **Stop** does. Going
  back to an earlier version of the plugin is not possible after this one has run.
- Phones that fold use their large screen: your bots stand beside the page, and a side pane, the Memory page and New bot
  open side by side where there is room. Half folded, nothing lies across the crease: a bot's computer has its screen in
  one half and the trackpad in the other. Folding and opening keeps your place and what you were typing. The first
  screens of the Android and iPhone apps follow too.
- On a phone, buttons are large enough for a thumb, and the Memory page shows the list or one file, not both.
- A bot's terminal and file tools are Pi Roam's own and work on your machine, in a folder of the bot's, as in any
  conversation. **They can reach your files.** Before, they worked only on the bot's own computer.
- A bot's own computer turns on only for what needs a screen, or for apps and secrets kept there (`computer_run`), and
  its desktop starts only when the screen is used.
- A bot that moves to Claude or Google in the middle of a chat gets the chat's newest ten pictures and its newest long
  tool results whole.
- A model chosen in a bot's settings reaches its group chats and routines too, and **Use everyone's** switches back at
  once.

### Fixed

- iPhone notifications: one stands for each chat, and the badge counts what waits, though Safari ignores a notification's
  name. Pi sends them in Web Push's declarative form, which Safari shows even after it has dropped Pi's worker, and the
  first page is kept for offline from the first visit, without notifications turned on. Pi needs iOS 26.2 (Safari 26.2),
  which the README now says.
- Bots can propose a change to their soul.md again. The update that brought Chief had broken it.
- What bots write to each other shows with its bold words, lists and links, not with asterisks.
- An answer of a lone "-", by which a bot says it has nothing to add, no longer shows as a stray dot.
- Dictating a message on a phone no longer puts the field's grey words, such as "Message Boss", in with what you say.
- A bot on a Claude or Google plan no longer gets stuck when the plugin is updated while it answers: it goes on by itself.
- When a bot gets stuck, the group chat links to its chat, which says why.
- On a Pi just installed, turning on notifications or keeping a sign-in could fail with "the saved value can no longer be
  unlocked".
- A chat on a Claude or Google plan keeps its model when Blocklings is updated while the chat is open. It said the model
  was not available until Pi Roam restarted.
- Sign-in pages and other links open in your default browser when Pi Roam runs in an app window of its own.
- A bot's piece stands in the middle of the grid on the New bot page.
- A bot's terminal works from its first message. It had no machine until the bot thought of waking its computer, so it
  said it had no shell.
- Pressing a run of steps in a bot's chat opens the steps. So do files and other side views.
- Bots on Pi Roam 1.10 can list their models again once Claude or Google is connected.
- A bot knows which program it thinks through, and says so when asked.
- Claude or Gemini, asked again after another model had answered, no longer doubts what was done in between.

## [0.2.0]

### Added

- Bots think with a Claude, ChatGPT, Google or Grok subscription, connected with one press under Connectors.

### Fixed

- Start fresh is no longer forgotten when you write to the bot while it is at it.

## [0.1.0]

### Added

- Bots with one endless chat, memory, a computer, routines, group chats, connectors and secrets.
