# Agent Deck

A Windows desktop workspace for [Claude Code](https://claude.com/claude-code). It combines terminals, a code editor, a live view of Claude and its agents, and a searchable memory of past sessions.

![Agent Deck showing the memory list, the terminal area and the live agent view](docs/screenshot.png)

*Shown with sample data.*

## Contents

- [Features](#features)
- [Themes](#themes)
- [Requirements](#requirements)
- [Installation](#installation)
- [Usage](#usage)
- [Session memory](#session-memory)
- [Agent states](#agent-states)
- [Data and privacy](#data-and-privacy)
- [Development](#development)
- [Troubleshooting](#troubleshooting)
- [Author and license](#author-and-license)

## Features

| Area | Description |
|---|---|
| **Terminals** | PowerShell, Command Prompt, Git Bash and Claude Code, in tabs or tiled side by side |
| **Editor** | Monaco-based editing, project-wide search, and Git changes, staging and commits |
| **Agent view** | Every step Claude and its agents take, with results, changed files and token counts |
| **Session memory** | All past Claude Code sessions, newest first and by project, ready to resume |
| **Usage** | Plan limits, and tokens by day, model and agent |
| **Access** | Connected services, tools, permission rules, skills and working folders for the current chat |
| **Commands** | One-click Claude, Git, Flutter, Node.js and Docker commands, project scripts and custom buttons |
| **Voice** | Dictation through Claude Code's `/voice`, with optional reading aloud and hands-free mode |
| **Appearance** | Nine themes, custom terminal colors, adjustable text size and a choice of agent characters |

## Themes

Choose a theme with the **Colors** button above the terminal. Select a picture to see it full size.

| | | |
|:---:|:---:|:---:|
| [![Twilight theme](docs/themes/twilight.png)](docs/themes/twilight.png)<br>**Twilight** (default) | [![Ember theme](docs/themes/ember.png)](docs/themes/ember.png)<br>**Ember** | [![Tide theme](docs/themes/tide.png)](docs/themes/tide.png)<br>**Tide** |
| [![Phosphor theme](docs/themes/phosphor.png)](docs/themes/phosphor.png)<br>**Phosphor** | [![Arcade theme](docs/themes/arcade.png)](docs/themes/arcade.png)<br>**Arcade** | [![Fjord theme](docs/themes/fjord.png)](docs/themes/fjord.png)<br>**Fjord** |
| [![Carbon theme](docs/themes/carbon.png)](docs/themes/carbon.png)<br>**Carbon** | [![Paper theme](docs/themes/paper.png)](docs/themes/paper.png)<br>**Paper** | [![Blossom theme](docs/themes/blossom.png)](docs/themes/blossom.png)<br>**Blossom** |

## Requirements

- Windows 10 or 11
- [Node.js](https://nodejs.org) with npm
- [Git](https://git-scm.com)
- [Claude Code](https://claude.com/claude-code), installed and signed in

## Installation

```powershell
git clone https://github.com/rashidjatoi/agent-deck.git
cd agent-deck
npm install
npm start
```

### File Explorer and command line (optional)

This adds **Open in Agent Deck** to the File Explorer right-click menu and a `deck` command, for the current Windows user only:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\open-anywhere.ps1
```

Run it again with `-Remove` to undo both.

## Usage

Open a project in any of these ways. Each folder gets its own window.

- **In the app:** click the folder name at the top left.
- **In File Explorer:** right-click a folder and choose **Open in Agent Deck**. On Windows 11 it is under **Show more options**.
- **In a terminal:** run `deck` for the current folder, or `deck "D:\path\to\project"` for another.

Then choose **Start Claude** to begin a chat, or **Past sessions** to return to an earlier one.

### Keyboard shortcuts

| Keys | Action |
|---|---|
| `Ctrl+P` | Open a file |
| `Ctrl+Shift+P` | Show all commands |
| `Ctrl+Shift+T` | New terminal |
| `Ctrl+Shift+M` | Session memory |
| `Ctrl+Shift+E` / `F` / `G` | Files / Search / Source control |
| `Ctrl+Shift+Space` | Talk to Claude |
| `Ctrl+S` | Save |
| `Ctrl+F` | Find in the terminal or file |
| `Ctrl+B` / `Ctrl+J` | Show or hide the side panel / Agents panel |
| `Ctrl+=` / `Ctrl+-` | Increase / decrease text size |
| `Shift+Enter` | New line in Claude |

## Session memory

Agent Deck keeps a readable record of each Claude Code session, including where the work left off.

- **Resume** reopens the original chat in its project folder.
- **Start from memory** replaces **Resume** when Claude has deleted the original chat. It starts a new chat from the saved record.
- **Read** opens the full record.
- **Use here** points the current Claude chat to that record.

Records are stored in `%USERPROFILE%\AgentDeckMemory`. `INDEX.md` lists every session, and each session has its own Markdown file. They update every minute while the app is open.

Claude is told about this folder when it is started from Agent Deck. In any other terminal, ask it to read `AgentDeckMemory\INDEX.md` in your user folder.

## Agent states

| State | Meaning |
|---|---|
| **Working** | Using a tool or thinking |
| **Waiting** | Claude has finished its turn and is waiting for you |
| **Finished** | The agent has given its final answer |
| **Check** | A step has had no result for 3 minutes: it is slow or needs approval |
| **Failing** | Three or more steps failed in a row |
| **Stopped** | You stopped it, or there has been no activity for 5 minutes |

States show whether steps ran without errors. They do not confirm that the result is correct.

## Data and privacy

- Claude Code's logs in `%USERPROFILE%\.claude\projects` are only read, never changed.
- Session records stay on your PC. They contain your messages, so they can include anything sensitive you typed into a chat. When Claude reads a record, its text is sent to Anthropic like any other message.
- Records remain after Claude Code deletes its own logs. Delete the files in `AgentDeckMemory` to remove them. A record is created again if its original log still exists.
- Dictation is handled by Claude Code, which sends the recording to Anthropic. Reading aloud uses the voices installed in Windows.

## Development

| Command | Purpose |
|---|---|
| `npm start` | Run the app |
| `npm test` | Run the logic tests |
| `npm run smoke` | Test the real app windows with sample data |
| `npm run smoke -- memory` | Run one part: `terminal`, `editor`, `windows`, `memory` or `views` |
| `npm run smoke -- gallery` | Take the theme pictures. Set `DECK_SHOTS` to the folder to save them in |

```text
main.js      Electron main process: windows, terminals and settings
preload.js   The limited bridge between the window and the main process
renderer/    User interface
src/         Session logs, memory, usage, access and workspace logic
scripts/     Windows integration
test/        Logic and window tests
```

Built with [Electron](https://www.electronjs.org), [xterm.js](https://xtermjs.org), [Monaco Editor](https://microsoft.github.io/monaco-editor/) and [node-pty](https://github.com/microsoft/node-pty).

Claude Code's log format is not a public interface, so a future update may require changes to `src/session-model.js` and `src/memory.js`.

## Troubleshooting

**`npm install` reports "Cannot find native binding"**
Install the [Microsoft Visual C++ Redistributable](https://learn.microsoft.com/cpp/windows/latest-supported-vc-redist), then run `npm install` again.

## Author and license

Created and owned by **Rashid Ali** ([@rashidjatoi](https://github.com/rashidjatoi)).

Copyright © 2026 Rashid Ali. Released under the [MIT License](LICENSE): you may use, change and share it, as long as you keep the copyright and license notice.

---

Agent Deck is an independent project and is not affiliated with or endorsed by Anthropic.
