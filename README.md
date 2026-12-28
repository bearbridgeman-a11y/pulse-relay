# Pulse Relay

Pulse Relay is a 45-second reaction game for a gaming event booth. Wait for all three lights and tap the button or press Space. A quick reaction earns more points, and consecutive hits add a streak bonus. Each round runs 18 signals and ends with a score that a player can save under their initials.

## Play

Open `index.html` in a browser. The game has no build step, external assets, or internet dependency. A new player can start immediately after the previous round.

## Run a booth with a second display

From this directory, serve the files on the booth computer.

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [the game](http://127.0.0.1:8000/) on the player screen. Use **Open display** and move that browser window to the second screen. The leaderboard updates when someone saves a score. The top five scores for the day stay in this browser profile. Each new day starts with an empty board. The setup runs without internet access.

## Tests

```sh
node --test tests/engine.test.cjs
```
