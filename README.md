# Ballistic: live build tracker

Live: https://subtoferalsloth11.github.io/ballistic-site/

A one-page, mobile-friendly tracker for the build of **Ballistic**, a third-person dodgeball game
(Godot 4.7). It shows overall progress, a live build timer, what is being worked on right now, the
agents running, every phase and task, screenshots, an activity log and the latest commits. The game
repository is private; this repo only holds the tracker.

The page polls `status.json` from raw GitHub every 30 seconds, so updates appear without waiting
for a Pages rebuild.

## Updating

```sh
./site.py start "aim line"                    # make a task current
./site.py pct "aim line" 60                   # partial progress
./site.py done "aim line"                     # finish it
./site.py now "Tuning catch timing"           # what is happening right now
./site.py shot /tmp/shot.png "Caption" --phase p1
./site.py agent CharacterPipeline running "Rigging"
./site.py push                                # refresh repo stats, commit, push
```

Add `--push` to any command to publish immediately. Preview locally with
`python3 -m http.server` and open http://localhost:8000/.
