# Changelog

## [Unreleased]

### Added

- Choose a bot's provider, model and effort when you make it.
- Bots can see how their notes link together (`map_memory`): what a note points to, what points to it, which notes
  nothing links to.

### Changed

- A bot that moves to Claude or Google in the middle of a chat gets the chat's newest ten pictures and its newest long
  tool results whole.
- A model chosen in a bot's settings reaches its group chats and routines too, and **Use everyone's** switches back at
  once.

### Fixed

- Sign-in pages and other links open in your default browser when Pi Roam runs in an app window of its own.
- A bot's piece stands in the middle of the grid on the New bot page.
- Claude or Gemini, asked again after another model had answered, no longer doubts what was done in between.

## [0.2.0]

### Added

- Bots think with a Claude, ChatGPT, Google or Grok subscription, connected with one press under Connectors.

### Fixed

- Start fresh is no longer forgotten when you write to the bot while it is at it.

## [0.1.0]

### Added

- Bots with one endless chat, memory, a computer, routines, group chats, connectors and secrets.
