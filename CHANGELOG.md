# Changelog

## [Unreleased]

### Added

- Choose a bot's provider, model and effort when you make it.
- Bots can see how their notes link together (`map_memory`): what a note points to, what points to it, which notes
  nothing links to.

### Changed

- A bot's terminal and file tools are Pi Roam's own and work on your machine, in a folder of the bot's, as in any
  conversation. **They can reach your files.** Before, they worked only on the bot's own computer.
- A bot's own computer turns on only for what needs a screen, or for apps and secrets kept there (`computer_run`), and
  its desktop starts only when the screen is used.
- A bot that moves to Claude or Google in the middle of a chat gets the chat's newest ten pictures and its newest long
  tool results whole.
- A model chosen in a bot's settings reaches its group chats and routines too, and **Use everyone's** switches back at
  once.

### Fixed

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
