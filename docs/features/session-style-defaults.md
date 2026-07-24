# FF5 session style defaults

FF5 Claude Code sessions enable Caveman and Ponytail at project scope. On every SessionStart event, `.claude/hooks/ff5-session-style-defaults.sh` supplies Caveman `full` and Ponytail `ultra` defaults before the first prompt.

Edit `.claude/settings.json` to change plugin or hook registration. Edit `CLAUDE.md` and the hook together when changing defaults. Users can explicitly change or stop either mode during a session.

Validate with:

```bash
claude --init-only
printf '%s' '{"hook_event_name":"SessionStart","source":"startup"}' | .claude/hooks/ff5-session-style-defaults.sh
```

Rollback by removing the `SessionStart` entry, Caveman plugin declaration, default-modes section, and hook file.
