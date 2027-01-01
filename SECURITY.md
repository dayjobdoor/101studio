# Security

Please report a vulnerability privately: on GitHub, "Security" → "Report a vulnerability". Say what someone could do with it and how to see it. You will get an answer within a week.

Only the latest version is maintained.

## What it is built to hold

- The studio's page runs in a sandboxed frame without network access and without an origin. Everything it asks of the Mac goes through messages that are checked.
- Without Pi Roam, its server listens on 127.0.0.1 only. The project and every call ask for a key made anew at each start; only the page's own files, which hold nothing of yours, come without it.
- The page reads files only from the Music folder, from folders a person chose in the Mac's own window, and those a person hands to it. Pi's agents play files only from the Music folder.
- The `101` command and the agents connected with `101 mcp` act as you do in a terminal: they can play any sound file you can read, and any address.
- Programs are started without a shell. Sheet music and data sheets are fetched from public addresses only. The addresses Pi's agents play are checked too, but a server that answers the player differently is not caught. A station or an address you play yourself is not checked.

How the parts work together: [docs/architecture.md](docs/architecture.md).
