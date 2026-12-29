# ISL for Visual Studio Code

The changes that wait for your decision, without leaving the editor.

- **To decide.** The changes that wait, the ones given to you first. Open one and read all its files side by side, before and
  after. A number on the icon says how many wait for you.
- **Approve or reject** from the list or from the page you are reading. If you reject, say why: the agent reads it before its
  next work. ISL's own rules stay in force: who started a change does not decide on it, and a rule can ask for more people.
- **Write next to a line.** If you reject the change, the agent reads your notes as the reason. If you approve it, they become an
  entry of the backlog.
- **Ask for a change.** Select some code, right click, *Ask ISL to Change This*. It goes in the backlog with the place it is about.
- **Send an error.** Select it, or copy it from the terminal, and run *ISL: Have ISL Find the Cause of This Error*.

## Install it

In ISL open your account, choose *Your editor*, and download the extension. Then in Visual Studio Code: *Extensions*, the `…`
menu, *Install from VSIX…*. Or from a terminal:

```
code --install-extension isl-1.0.0.vsix
```

## Connect it

Press the ISL icon and *Connect to ISL*. Your browser opens on ISL: check that the page shows the same letters as the editor,
and say yes. The editor never sees your password.

The editor can read what you can read, decide on changes, and add to the backlog. It cannot do anything else: no settings, no
releases, no accounts. It stays connected as long as a browser would, and you can sign it out from *Where you are signed in*.

What it keeps is in the secret storage of Visual Studio Code. It talks to the address you typed and to no other, and sends no
usage data to anybody.
