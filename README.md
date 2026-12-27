# Agent Deck

A desktop terminal and code editor with a live view of Claude Code and its agents.

## Set up

You need Windows 10 or 11, [Node.js](https://nodejs.org), [Git](https://git-scm.com) and [Claude Code](https://claude.com/claude-code).

```powershell
git clone <this repository's address> agent-deck
cd agent-deck
npm install
npm start
```

To add **Open in Agent Deck** to File Explorer and the `deck` command, run:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\open-anywhere.ps1
```

## Open a folder

**Start it:** run `npm start`, or double-click **Agent Deck** on the desktop if you made a shortcut.

**Open any folder:**
- In File Explorer, right-click a folder, or the empty space inside one, and choose **Open in Agent Deck**. On Windows 11 it is under **Show more options**.
- In PowerShell or Command Prompt, type `deck` for the current folder or `deck "D:\some folder"` for another.
- In the app, click the folder name at the top left.

Each folder gets its own window. To add or remove the right-click option and the command, run `scripts\open-anywhere.ps1` (add `-Remove` to undo).

## What it does

- **Terminals:** PowerShell, Command Prompt, Git Bash and Claude, in tabs or tiled side by side
- **Live bar:** the line above the terminal shows what Claude and each busy agent are doing right now
- **Office view:** Claude and its agents drawn as people at desks: typing, finished, waiting, or asking for help
- **Characters:** agents appear as cartoon tech leaders (Mark, Elon, Bill and others) with their real task underneath. Change the style under Themes and settings.
- **Connections and access:** connected services, tools, permission rules, skills and working folders for the chat you are watching
- **Memory:** every past Claude session on this PC, newest first, with its project and where you left off. **Resume** carries on with that chat, **Read** shows its memory, and **Use here** points the chat you have open to it.
- **Usage:** your plan limits, tokens per day and model, and what each agent in the chat has written
- **Agents panel:** every step Claude and its agents take, whether each step worked, files changed, and tokens written
- **Editor:** open, edit and save files, with search across the project and Git changes and commits
- **Commands:** every Claude command from the official list, plus one-click Claude, Git, Flutter, Node and Docker commands, plus the scripts found in your project and your own buttons
- **Voice:** click Talk (or Ctrl+Shift+Space) to speak to Claude, have replies read aloud, or go hands-free. Listening uses Claude Code's own `/voice`, which sends your recording to Anthropic to turn it into text. Reading aloud happens on this PC.
- **Colors:** the Colors button above the terminal changes the theme, terminal color, text color and text size
- **Themes:** Twilight, Ember, Tide, Phosphor, Arcade, Fjord, Carbon, Paper, Blossom

## Shortcuts

| Keys | Action |
|---|---|
| Ctrl+P | Open a file |
| Ctrl+Shift+P | All commands |
| Ctrl+Shift+T | New terminal |
| Ctrl+Shift+Space | Talk to Claude |
| Ctrl+Shift+M | Memory of all sessions |
| Ctrl+S | Save |
| Ctrl+F | Find in terminal or file |
| Ctrl+B / Ctrl+J | Side panel / Agents panel |
| Ctrl+= / Ctrl+- | Text size |
| Shift+Enter | New line in Claude |

## What the agent states mean

| State | Meaning |
|---|---|
| working | Using a tool or thinking |
| waiting | Claude has finished its turn and it is your move |
| finished | The agent has given its final answer |
| check | One step has had no result for 3 minutes: slow, or waiting for your approval |
| failing | 3 or more steps failed in a row |
| stopped | You stopped it, or nothing has happened for 5 minutes |

These come from Claude Code's own log in `.claude\projects` in your user folder, which this app only reads.
They show whether steps ran without errors. They cannot tell you that the result is correct, so still check the work.
The log format is not an official interface, so a future Claude Code update could need a change in `src/session-model.js`.

## Where the memory is kept

In `AgentDeckMemory` in your user folder. `INDEX.md` lists every session, and each session has its own file. It is updated every minute while Agent Deck is open, and catches up when you start it.
A memory holds your messages, Claude's last message, its summaries, the to-do list and the files changed. It stays on this PC, and stays after Claude deletes its own old chat logs. If you typed a password into a chat, it can be in there too.
Claude started from Agent Deck is told about this folder. In any other terminal, ask Claude to read `AgentDeckMemory\INDEX.md` in your user folder.

## Tests

`npm test` checks the logic. `npm run smoke` opens real windows with sample data and tests them, in parts that run side by side. `npm run smoke -- memory` runs one part.

## If `npm install` cannot unpack Electron

"Cannot find native binding" means Windows is missing the Microsoft Visual C++ runtime. Install it from Microsoft, then run `npm install` again.
