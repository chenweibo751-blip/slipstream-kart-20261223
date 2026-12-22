# Slipstream Kart — Tidegate Grand Prix

[![make.fun bounty](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounties/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/chenweibo751-blip/slipstream-kart-20261223/rank.svg)](https://make.fun/bounties/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/chenweibo751-blip/slipstream-kart-20261223/reward.svg)](https://make.fun/bounties/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

An original top-down kart racer: 8 racers, 3 laps of the Tidegate Circuit,
item boxes, a starting grid, live standings, a minimap and a podium finish.
Everything is drawn in code on a canvas; sounds are synthesised with
WebAudio. No network, no external assets, no build step.

## The interlock — every system feeds the next

1. **Drift** through corners (Shift + steer) to charge your Slipstream meter.
2. **Tail a rival** in their slipstream to charge it twice as fast — ribbons
   of air stream off your kart while you are in the pocket.
3. **Release Shift** to spend the meter as boost (or tap Shift with a big
   meter to spend it on a straight).
4. **Boost through a Tide Gate** — the glowing teal arches — to upgrade the
   item in your slot by one tier (★1 → ★3), or to be granted one outright.
5. **Item draws scale with position**: leaders draw defensive Aegis Shields
   and Ink Slicks; trailing racers draw Homing Sparks, Draft Magnets and
   Rocket Boosts, at higher tiers. Comebacks are built into the economy.

So the loop is drift → tail → boost → gate → stronger item → overtake →
defend. Skipping any step makes the next one weaker.

## Items

- **Rocket Boost** ▲ — a burst of speed, longer at higher tiers.
- **Aegis Shield** ⬢ — a bubble that blocks one hit.
- **Ink Slick** ● — drops slippery ink behind you (more puddles per tier).
- **Homing Spark** ✦ — seeks the racer ahead and spins them out.
- **Draft Magnet** ◉ — pulls you toward the racer ahead with extra pace.

## Controls

- Drive: arrow keys or WASD
- Drift / boost: **Shift** (hold + steer to drift, release to boost)
- Use item: **Space**
- Pause: **P** · Restart: **R** · Start: **Enter** (or click)

Off-track grass and sand slow you down, the runoff barrier keeps laps
honest, quarter-track checkpoints mean corners cannot be cut, and the seven
AI rivals follow a racing line, dodge slicks, use their own items and
rubber-band gently so the pack stays a race.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

Or serve `game/` with any static HTTP server and open `game/index.html`.
Add `?demo=1` to watch the AI drive your kart.
