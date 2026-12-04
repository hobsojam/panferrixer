# Panferrixer

Panferrixer is the working title for an exploration game about a human mind merged with a
small robot. The game combines travelling through a hostile mountain world, searching ruined
installations for upgrades, and manually guiding cruise missiles to the targets that stand in
the way.

The game is built for the browser with TypeScript and the 2D canvas, without a game engine. It
can be played from start to finish; the numbers that balance it are still placeholders waiting
for playtesting. The detailed vision, research, and open design questions live in
[`design-notes.md`](design-notes.md); that document also records ideas that were considered
and not built.

## The game

You start in one town with a small, weak robot. Destroy domes and other buildings, search the
ruins for the seven parts that make it stronger, and once every part is found, two bosses come
out. Destroying the **assessor** wins the game.

The game includes:

- **The dashboard:** the robot's state-of-mind trace, energy and armour displays, action
  panels, a map, and synthesised sound effects. The trace shows the robot's sense of danger:
  calm when safe (so a save or a rest will work), wilder the nearer an alerted enemy, a shudder
  when something notices it, and a skipping beat when energy or armour runs low. It is a heart
  monitor: beats sweep across it, and under threat or low on energy you hear them too, faster the
  greater the danger, carrying on under flights and attacks.
- **One generated world:** ten towns, each the centre of a network with its power station,
  domes and other buildings, joined by valleys and cut up by impassable high ground. Most
  towns sit inside a mountain arc with one or two gaps, the only ways in for the robot and
  enemies alike; a couple stay open.
- **Maps and movement:** local and full-map views, plus pathfinding that walks the robot to a
  chosen reachable cell. Intact buildings block the way; ruins do not.
- **Missile strikes:** targeting nearby buildings and enemies, then a forward-looking
  wireframe flight over generated terrain, with terminal target art, collisions, misses and
  explosions. A nearer target is a shorter flight. A defended target fires aimed bursts at the
  missile in the last seconds, which the player dodges. A jamming target takes the direction
  marker away for short spells during the cruise and breaks up the view. These come with the
  hardened machines found further from the start: the **blinder** (a hunter that jams), the
  **warden** (a defender with point defence) and, in the far towns, the **bastion** (a defender
  that does both). Each has its own name and silhouette, and in the flight its weapons are picked
  out in the warning colour. Feel-test toggles in `src/config.ts` put defences on every target.
- **Network shields:** suppressed for a timed window by striking a power station or using
  grid disable.
- **Persistent destruction:** a successful unshielded strike leaves a ruin on the map.
- **Salvage:** ruins and the wrecks of hunters, defenders and haulers can hold energy, armour and missile
  supplies, rolled unit by unit for each kind. A fixed set of seven parts is also placed in
  buildings across the world, at least two of them in far towns. A visible scan pulse marks
  ruins and wrecks that still hold something, and walking close enough collects it.
- **Upgrades:** each of the first six parts gives one upgrade: two more armour plates, two more
  energy cells, four more missile slots, a faster turret with a second pair of guns,
  countermeasures that weaken jamming, and a longer, more frequent grid disable. Added capacity
  arrives full. The dashboard names what a part gives, raises the prototype's mark, and lights
  the upgrades held.
- **Signal decoder:** the seventh part, always in a near town, lets the robot read the
  machines' messages. Each comes from a real event (a unit alerted, help called, a unit being
  built, a boss deployed) and names its network and unit (`NET 4: BLINDER 1`). Nearby networks
  are heard; urgent signals are heard from anywhere. The line types out under the gauges while
  the sender pulses on the map.
- **Enemies that move in real time:**
  - Each network's **hunter** guards its town. Coming within sight alerts it. It closes in
    over its own network's ground, fires across the edge when the robot is in range, and
    makes rounds of the domes while its network's power is cut.
  - **Defenders** wait hidden in domes until disturbed, then guard the area around their dome.
  - **Patrollers** walk wide loops between the towns, investigate scans, missile hits and
    power cuts, and run to the nearest armed enemy for help when they see the robot. They are
    lightly armed themselves.
  - Each network's **hauler** carries cargo between networks: it loads at a power station or
    mine, takes the load to a dome in a neighbouring network (out through one wall gap, in
    through another), loads again there, and moves on. It picks a different neighbour each trip,
    never straight back if it can help it, carries to whichever has the least supply in stock,
    and skips networks whose domes are all destroyed. It
    never attacks. Seeing the robot, a scan ring that reaches it, or a missile hit nearby sends it
    fleeing, slower than the robot can walk, and it carries on with its trip once nothing has
    scared it for a while. One missile destroys it, and its cargo of energy and armour lies in
    the wreck for the scan and pickup to find.
  - Each role moves at its own pace: the hunter is the fastest of the fighters and the
    defender the slowest. The robot can outwalk any of them, except a patroller running for help.
  - Enemies carry a limited magazine and withdraw to an intact dome in their network to rearm
    once it is empty. With every dome there destroyed, they cannot rearm and fall out of the fight.
- **Replacement:** working domes build destroyed patrollers, haulers and defenders again, one at
  a time per network, oldest loss first. A build needs an intact dome (a defender's own), the
  network's power on, and a unit of supply, which haulers deliver; it takes a minute of powered
  time. A power cut pauses it, and losing the dome loses it. Hunters are never replaced, and caps
  per network and over the world stop the domes outbuilding the player. A replacement carries no
  cargo, and building it clears away its old wreck, so salvage first. Killing haulers starves the
  domes.
- **Comms centres** call for support when the robot stays in their network: the network's hunter
  is alerted, and patrollers nearby come to look. Destroying the centre or cutting its network's
  power silences it.
- **Two bosses,** one of each and never replaced. They come out once all seven parts have been
  collected, and roam between networks. A comms centre's report draws them too.
  - The **listener** wanders and pauses. It goes to search wherever a report or a scan came from,
    and can be shaken off. It jams missiles.
  - The **assessor** tours the networks until a report or the sight of the robot alerts it. Then
    it pursues the robot for good, slowly. It has point defence and fires more volleys.
- **Winning:** a missile that destroys the assessor ends the game. The last signal types out,
  then PROTOTYPE ACCEPTED, and a summary of the run (game time, machines destroyed, missiles
  fired). The listener is optional.
- **Incoming attacks:** a first-person turret defence in which the player turns and fires
  at incoming missiles. Each missile that gets through cracks the armour plate facing it.
  Choosing a target or a walk point stops time, so there is always a chance to strike back.
- **Missile rack:** the robot carries eight missiles, and every launch uses one. Missile
  supplies in ruins refill it; an empty rack cannot fire.
- **Energy and armour:** energy drains with time and walking. Standing still out of danger
  mends cracked plates at an energy cost. Running out of energy, or losing every armour
  plate, destroys the robot.
- **Saving:** S saves on the dashboard, refused while the robot is threatened, and collecting a
  part autosaves once the robot is safe. The two slots are kept in the browser's local storage.
  After death, and on opening the page with a save, a chooser offers the save, the autosave or a
  new game. A save from a different build or config is shown but cannot be loaded.

## Playing

The latest `main` is published to GitHub Pages: <https://hobsojam.github.io/panferrixer/>.
It is deployed automatically after every merge, once typecheck, tests and the audit pass.

## Running

```sh
npm install
npm run dev
```

Open the local URL printed by Vite.

## Controls

The prototype is played with the keyboard. During an incoming attack, the mouse can also aim
the turret.

| Context | Controls |
|---|---|
| Opening the page with a save | Arrow keys choose the save, the autosave or a new game; Space or Enter confirms; Escape starts a new game. |
| Dashboard | Arrow keys move between actions. Space or Enter activates the selection. S saves (not while threatened). M toggles sound. |
| Map panel | Move right from the action grid to select the map. Space or Enter toggles the local and full-map views; Left returns to the actions. |
| Move | Use the arrow keys to position the cross. Space or Enter sets a walking route; Escape cancels. |
| Scan | Select **SCAN**, then press Space or Enter. The result reports the nearest eligible drop when it is in range. |
| Grid disable | Select **GRID DISABLE**, choose a power station with the arrow keys, then press Space or Enter to suppress that station's network shields. Escape cancels. |
| Missile targeting | Use the arrow keys to position the cross near a building. Space or Enter fires at the selected target; Escape cancels. |
| Missile flight | Hold Left or Right to steer. The missile flies forward at a fixed speed and altitude. Against a defended target, a flash on the target means a burst is coming at you: sidestep it, then come back onto the target. |
| Flight result | Press Space or Enter to return to the dashboard. |
| Incoming attack | Arrow keys turn the turret; hold Space to fire. Or click to capture the mouse, then move it to aim and hold the left button to fire; Escape releases it. The dashboard returns by itself when the attack is over. |
| Robot destroyed | Once the wreck has shown, choose a save or a new game as on opening the page. With no save, Space or Enter starts a new game. |
| Game won | After a few seconds, press Space or Enter to start a new game. The saves are kept. |

## How the prototype works

The title, dashboard, missile flight, incoming attack, destroyed and won screens are one state
machine, updated at a fixed timestep. Dashboard state is kept across the other screens, so
movement, destroyed buildings, collected drops, energy and armour persist. A save is that
dashboard state as JSON: the world is rebuilt from the config's fixed seed, and the dashboard's
chance rolls are seeded from its clock, so a loaded game plays on exactly as it would have. Enemies, the shield clock
and the batteries keep running during flights and attacks; time stops only while choosing a
missile target or a walk point.

The world is generated deterministically as a single terrain grid. Towns and their buildings
are placed across the grid, routes connect passable cells, and movement refuses destinations
that cannot be reached without crossing high ground. The map can show either a local window
centred on the robot or the full world.

During a missile flight, the missile moves straight and level while the player steers
laterally. The top of the filled ground plane is the flight altitude: terrain above that edge
can be hit, while terrain below it is scenery the missile passes over. Collision samples the
same silhouette that is drawn on screen. Terrain is generated from a seed and validated so a
flyable route exists before it is used.

Most buildings are protected by their network's shields. Hitting the network's power station,
or selecting it with grid disable, opens a timed window in which other buildings can be
destroyed; the power station itself survives. A successful unshielded hit turns the chosen
building into a ruin. Drops remain hidden until their building has been destroyed; scanning
then sends a visible pulse across the map and gives progressively better information at
closer ranges. Walking close enough collects the drop automatically.

Enemies route over the terrain only: they cannot cross high ground but may pass through
buildings. Each one is a small state machine (posted, patrolling, alerted, rearming, and for
patrollers investigating and running for help). An alerted enemy in range opens an attack,
after which a short breather lets the player reply before anyone may attack again.

The rules record what happens as events in a numbered log, without calling listeners mid-update.
The signal decoder reads that log, and the sound effects are worked out by comparing one state
with the next, so the rules stay pure and deterministic.

## Project layout

| Path | Purpose |
|---|---|
| `src/main.ts` | Browser entry point: canvas, game loop, and screen rendering |
| `src/app.ts` | Top-level state machine across the title, dashboard, flight, attack, destroyed and won screens |
| `src/dashboard.ts` | Dashboard actions, movement, scanning, ruins, drops, energy, armour, and enemy behaviour |
| `src/dashboard-render.ts` | Dashboard, maps, routes, and status rendering |
| `src/local-map.ts` | Deterministic world, towns, terrain tiers, buildings, and enemy placement |
| `src/map.ts` | Where the ten networks sit on the world map |
| `src/route.ts` | Passability and route finding |
| `src/enemy-move.ts` | Enemy movement over the terrain, with remembered routes |
| `src/defence.ts` | Incoming-attack turret simulation |
| `src/defence-render.ts` | Incoming-attack rendering |
| `src/armour.ts` | Armour plates: which plate a hit cracks, mending, and replacement |
| `src/plates.ts` | Armour plate drawing shared by the dashboard and the attack view |
| `src/destroyed-render.ts` | The robot-destroyed screen |
| `src/won-render.ts` | The ending and run summary |
| `src/menu-render.ts` | The save chooser on the title and destroyed screens |
| `src/save.ts` | Save files, version stamps, and the chooser's rules |
| `src/upgrades.ts` | What each part upgrades |
| `src/events.ts` | The log of game events |
| `src/signals.ts` | The signal decoder: which events are heard, and how they read |
| `src/hardened.ts` | The names and looks of hardened enemies |
| `src/state-trace.ts` | What the state-of-mind trace shows (danger, alarm, failing systems) and the heartbeat behind it |
| `src/flight.ts` | Fixed-timestep missile simulation |
| `src/terrain.ts` | Seeded flight terrain and flyability validation |
| `src/render.ts` | Missile-flight rendering |
| `src/building-art.ts` | Shared line art for building targets |
| `src/explosion.ts` | Hit and crash effects |
| `src/sound.ts` | Synthesised dashboard and missile-flight sound effects |
| `src/input.ts` | Keyboard and mouse input |
| `src/input-gate.ts` | Keeps a press on one screen from carrying over to the next |
| `src/rng.ts` | Seeded random numbers |
| `src/types.ts` | Shared flight-terrain types |
| `src/config.ts` | Tuning values and display configuration |
| `test/` | Unit tests for the game rules and generated terrain |

Game rules are kept separate from canvas rendering so they can be tested without a browser.

## Checks

```sh
npm test
npm run typecheck
npm run build
```
