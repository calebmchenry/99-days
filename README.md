# 99 Days

99 Days is a cooperative forest survival game inspired by *99 Nights in the Forest*. Take a 13½-minute trip through three nights or guide your group to Day 99. Chop pines, feed a shared fire, cook for the group and bring lost rabbits home.

## How a session works

1. One person starts a local server on a computer.
2. Everyone connects to the same Wi-Fi. Players open the server's local address in a browser on an iPad or phone.
3. Players join the same forest, gather supplies by day, and defend their camp at night.

The local server hosts the web game and runs the shared session. Players join without installing an app or using an external game service.

## What smooth play means

- Players can move, look around, and interact using only touch, even on a small phone screen.
- Walking past trees or over uneven ground feels predictable. Players shouldn't snag on scenery or snap back to an earlier position.
- If two players grab the same item, only one gets it. Everyone sees the item disappear and agrees on the state of the camp and the time of day.
- A player who briefly loses Wi-Fi can rejoin the session without restarting the night for everyone.

## Run a Wi-Fi playtest

Use standard Godot 4.6.2 with matching Web export templates, Node.js 22 or newer, npm, Make, and OpenSSL 3. On macOS the Makefile looks for Godot in /Applications. Elsewhere it uses `godot` on PATH. Set `GODOT=/path/to/godot` to override it.

```sh
make play
```

This exports the single-threaded Web build to `build/web`, installs server dependencies as needed, and starts one Node process for HTTPS and WebSockets. Use `PORT=9000 make play` to change the default port of 8080.

1. Allow incoming connections on the laptop if prompted. Use a trusted network where devices can reach each other. The server listens on all IPv4 interfaces and anyone who can reach it can join.
2. On each phone, open the printed **Network** URL for the laptop's Wi-Fi address. On the laptop you can use the **Laptop** URL.
3. Godot requires a secure browser context. The server generates a self-signed development certificate under `build/tls`. Expect a certificate warning on first visit. Only proceed for your own verified laptop address. Devices that block exceptions need a trusted certificate.
4. Hold your phone sideways and tap **Join**. The game requests fullscreen landscape on supported phones. If your browser stays upright, the game rotates inside the page. Turn the top of the phone to the left. The first person to join becomes the lobby leader. Tap **Join** on the other device and check that both screens list both players. Only the leader should see **Start**.
5. The leader can tap the mode selector above **Start** to switch between **3 nights** and **99 days**. The short run is selected by default. Tap **Start** and check that everyone sees Day 1, the same countdown and teammates with distinct colors and names.
6. Have two players swing at the same pine. Check that it falls once, the logs disappear for everyone as they are collected, and the same fire lights up on every screen.
7. Turn a phone with rotation lock on and off. Try walking, turning the camera and opening the map in landscape. Check that the game stays connected. Compare the fuel meter, the red help marker when a teammate falls, the map when the forest expands, and the sunrise recap. For a reconnect check, interrupt Wi-Fi briefly on just one device while the others stay in the game.

If the leader leaves before starting, the next player becomes leader. Late arrivals enter an active game immediately. During a run, keep the game tab open if Wi-Fi drops. The game retries automatically, and teammates can see who is offline. For 60 seconds after the server detects a disconnect, you keep your player number, health, hunger and supplies. Living players return beside the fire. If a carrier disconnects, any passengers and lost rabbits remain at the last reported position for another player to help. The clock keeps running even if everyone briefly disconnects. Closing all tabs resets an active run once the last reservation expires. Reloading the page or reconnecting after the timeout joins as a new player.

Stop the server with Ctrl+C. Use `make web` to rebuild while serving, then reload the browsers. Use `make serve` to serve an existing build. Run `make test` to export, check the Godot scenes and touch controls, and exercise the WebSocket server with a simulated clock. The tests include a three-player idle camp, a full three-night run and a 99-day expedition.

## A first family trip

Each day lasts three minutes and each night lasts 90 seconds. Dusk and dawn take the final 20 seconds of their respective phases. These are suggested jobs. The group wins by surviving the third night, even if some jobs are unfinished.

| When | What to try together |
| --- | --- |
| Day 1 | One player chops while another gathers logs. Feed three to light and fill the fire. Build a map and fishing pole. Work toward eight logs fed and watch for the deer beyond the firelight. |
| Day 2 | Finish the first fire upgrade to open the cabin trail. Visit the gold square on the map for a chest while someone catches fish and cooks. Feed the fire again and build a shelter before the rain. |
| Day 3 | Find the pink diamond, rescue Pip and return to the lit circle. Place a wall or trap north of the fire. Guard the fire with axes until dawn. |

In **99 days**, each sunrise earns one day, plus one for the shared bed and one per rabbit saved. All four rescues and the bed earn six days per sunrise. The HUD celebrates milestones along the way. In **3 nights**, the same bonuses count toward the group's score and all three nights still play out.

## Controls

- Drag the lower-left joystick to move relative to the camera. Push farther to move faster.
- Drag outside the buttons to rotate the camera. Pinch with two fingers outside the buttons to zoom. You can keep moving while adjusting the camera.
- Tap the lower-right arrow to jump. Land before jumping again.
- The starter axe is already equipped. Tap **Chop** near a pine, or use the axe to hit a wolf attacking camp. Select the shovel or pickaxe and tap **Swing** near a clay mound or boulder. Built tools are shared and stay in each inventory for the run.
- Tap a wood, clay, stone or fish stack to select it. Hold **Drop** above Jump for 3 seconds to leave one item in front of you. Release early or slide off to cancel. Teammates can collect it immediately. You can collect it again after 2 seconds, so move away to leave it behind.
- On desktop, use the arrow keys, mouse drag, scroll wheel, and Space.

## Fire and forest

Everyone starts with an axe and the fire starts cold. Stand within 2.5 meters of a pine and land three hits. Teammates can combine swings. Each fallen tree releases four logs. Walk over the logs once they land. **Plant** at a stump to grow a replacement in 45 seconds. Untended stumps regrow after nine minutes.

Stand within 3 meters of the fire and tap **Light** or **Feed**. Each log adds up to 90 seconds of fuel. The fuel bar shows the remaining supply at the normal burn rate. At zero fuel the flames and dotted safe circle disappear. Relight the fire to restore protection. Unlocked forest stays open.

The log counter tracks the whole group's contributions for the run. **Boost** lets you keep adding logs toward an upgrade when the fire is nearly full. The first upgrade takes two pines' worth of logs. The next three upgrades cost another three, four and five pines respectively.

| Fire tier | Total logs fed | Fuel capacity | Lit circle | Open forest |
| --- | ---: | ---: | ---: | ---: |
| 1 | 0 | 270 s | 10 m | 30 m |
| 2 | 8 | 315 s | 11 m | 60 m |
| 3 | 20 | 360 s | 12 m | 90 m |
| 4 | 36 | 405 s | 13 m | 120 m |
| 5 | 56 | 450 s | 14 m | 150 m |

Each new run generates 450 pines across the five rings. Fog and the server limit movement and gathering to the open forest. The workbench has its own upgrade track.

## Map, chests and rescues

Tap the round map to see the larger map, team progress and gear. Your white ring and teammates' colors match the characters in the world. The map rotates with the camera. The orange arrow points back to the fire. A red cross and a separate direction indicator mark a downed teammate. Crafting the map upgrade adds ponds, dropped supplies and hidden caches.

Every new ring has a lost rabbit (pink diamond), a chest in a cabin or watchtower (gold square), and a cache (green square with the map upgrade). Stand within 2.5 meters and tap **Open**. Each chest or cache grants two meals and a bandage once for the whole group. Landmark chests also give shared equipment.

| Tier | Rescue | Landmark | Equipment |
| --- | --- | --- | --- |
| 2 | Pip | Cabin | Iron axe fells a pine in two hits. |
| 3 | Maple | Watchtower | Trail boots raise running speed from 5 to 5.6 m/s. |
| 4 | Moss | Cabin | Warm coats halve exposure damage after the first night. |
| 5 | Clover | Watchtower | Lucky creel adds one meal per cooked fish. |

Tap **Rescue** at a rabbit and walk back into the lit circle. Each player can escort one rabbit at a time. If the carrier falls or disconnects, someone else can pick up the rabbit. Rescued rabbits stay at camp for the run.

## Surviving the night

Everyone starts with 100 HP and 100 food. Exposure outside the lit circle costs 1 HP per second on the first night and 2 HP per second thereafter. When the fire is out the whole camp is exposed.

On the first night, the deer approaches from 24 meters away. It stops just outside the dots and watches the group until dawn. It keeps its distance even if the fire goes out or the ring grows. On later nights it checks every 15 seconds for a living player outside firelight. It runs a little faster than you, hits for 20 HP and retreats when you reach safety.

After the first night, events rotate between rain, a raid from the north and a wolf pack from the east. Rain doubles the burn rate unless the group builds a shelter. During a raid, each wolf that reaches the fire drains 60 seconds of fuel. Pack wolves hunt survivors around camp. Two hits with the starter axe can stop an attacking camp wolf. Place traps and walls on its approach.

At zero HP you keep your supplies. A teammate within 1.5 meters can choose **Bandage** to spend one shared bandage and revive you on the spot with 60 HP. The group starts with two bandages. Alternatively, tap **Carry** and walk inside the lit circle to revive a friend immediately at full health. If a friend is already down in firelight, tap **Revive**. The rescued player's camera follows the carrier. If the carrier falls, everyone being carried lands beside them.

When nobody is left alive, the run ends. After a loss or victory anyone can tap **Restart** to generate a fresh forest in the same mode. **Quit** returns just that player to the title screen.

## Wildlife

Wildlife activates as each fire tier opens. Wolves and bears hunt day and night. Animal density increases with distance from camp, even after accounting for the larger outer rings.

| Forest tier | Distance from camp | Wolves | Bears |
| --- | --- | ---: | ---: |
| 1 | 0–30 m | 0 | 0 |
| 2 | 30–60 m | 4 | 0 |
| 3 | 60–90 m | 10 | 0 |
| 4 | 90–120 m | 14 | 7 |
| 5 | 120–150 m | 9 | 27 |

Wolves and bears chase the nearest living player within 10 meters and turn back if drawn more than 15 meters from home. Run at full speed toward camp to escape. Bears stop chasing inside 90 meters and wolves stop inside 30 meters. A wolf bite costs 10 HP and a bear hit costs 25 HP. Each animal can hit once every 1.5 seconds. Night exposure still applies.

## Gathering supplies

In forest tier 1, walk within 1.5 meters of a small rock near camp and tap **Collect** for one stone. Spent starter rocks return at dawn. Large rocks in tiers 2–5 shrink after two and four pickaxe hits and disappear on the sixth. Each hit releases one floating stone for either player.

Walk within 1.5 meters of floating wood, clay or stone to collect it automatically. The inventory expands beyond eight slots as needed. Each new resource fills the next slot, and repeat pickups stack there. The server checks the reported ground position and awards each item once. If you stay disconnected for 60 seconds, your supplies return to their last pickup spots.

## Workbench

Walk within 3 meters of the table beside spawn and tap **Build** above and to the left of Jump. Build appears even with an empty hand and leaves your selected item action available. Scroll to see all recipes. Tap a highlighted recipe to spend your own materials. Shared equipment is available to anyone who joins later.

For a wall, trap, garden or shelter, select the recipe and walk to an open patch 6–11 meters from the fire. Turn to aim the preview 2.4 meters ahead. Tap **Place** when the ground is green. Red means move away from obstacles or other buildings. Materials are charged only on successful placement. **Cancel** leaves your inventory unchanged. The clock keeps running while the shop is open.

| Tier | Build | Wood | Stone | Clay | Effect |
| --- | --- | ---: | ---: | ---: | --- |
| 1 | Map | 1 | 0 | 0 | Adds supplies, caches and ponds to everyone's map. |
| 1 | Bandage | 1 | 0 | 0 | Adds one shared field revival. |
| 1 | Wall | 2 | 0 | 0 | Holds an attacking camp wolf for four hits. |
| 1 | Trap | 1 | 1 | 0 | Stops one attacking camp wolf. |
| 1 | Garden | 3 | 0 | 0 | Supplies two shared meals at each sunrise. |
| 1 | Shelter | 4 | 0 | 0 | Prevents extra fuel loss in rain. |
| 1 | Fishing pole | 2 | 0 | 0 | Lets everyone cast at ponds. |
| 1 | Upgrade to tier 2 | 3 | 1 | 0 | Unlocks the bed, pickaxe, shovel and brick oven. |
| 2 | Bed | 4 | 0 | 0 | Adds one day per sunrise and restores up to 25 HP to each survivor in firelight. |
| 2 | Pickaxe | 2 | 1 | 0 | Swing within 2.5 meters of a large rock to mine one stone. |
| 2 | Shovel | 1 | 1 | 0 | Swing within 2.5 meters of a red mound to knock out one clay. |
| 2 | Brick oven | 0 | 1 | 4 | Bakes fish without a fire and adds one extra meal. |
| 2 | Upgrade to tier 3 | 4 | 2 | 0 | Unlocks the spear, bow and arrows. |
| 3 | Spear | 2 | 1 | 0 | Tap **Thrust** to hit the nearest animal in front of you within 3 meters. |
| 3 | Bow | 3 | 0 | 0 | Equip to aim and shoot arrows. |
| 3 | 6 arrows | 1 | 1 | 0 | Adds six shots to the shared camp supply. Craft as often as needed. |

Clay mounds appear in forest tiers 1 and 2. Each holds six pieces. The mound shrinks after two and four hits and disappears on the sixth. Walk over the floating clay to collect it.

## Bow and spear

Select **Bow**, drag to put the white dot on an animal’s torso and tap **Shoot**. Tilt down to aim closer or up to reach 18 meters. Arrows fly forward at 16 meters per second and arc under gravity, so lead moving targets. Trunks and boulders can block a shot. Every shot uses one camp arrow, even on a miss. The dot turns red when the supply runs out.

Both weapons take two hits to defeat a wolf or night deer and three for a bear. Teammates can combine hits.

## Fishing

Select **Pole** and drag the camera to aim. Tilt down for a shorter cast or up to reach up to 9 meters. When the ring turns yellow over a pond, tap **Cast**. Wait for the two-note chime and **!** above the bobber, then tap **Hook** within 2.5 seconds. Hooking early, switching items or moving more than 12 meters from the bobber ends the cast.

The catch lands beside you and can be picked up by anyone after 1.1 seconds. Fish share a stack. Select it to see which species will drop next. Quality runs from 1 (bluegill) to 6 (sturgeon). Higher quality fish are larger. Pond colors on the minimap match the water in each forest tier.

| Tier | Water | Bluegill | Perch | Bass | Trout | Salmon | Sturgeon |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Mint | 60% | 28% | 10% | 2% | 0% | 0% |
| 2 | Cyan | 35% | 35% | 20% | 8% | 2% | 0% |
| 3 | Blue | 15% | 25% | 32% | 20% | 7% | 1% |
| 4 | Violet | 5% | 12% | 25% | 32% | 21% | 5% |
| 5 | Pink | 0% | 5% | 12% | 28% | 35% | 20% |

## Cooking and hunger

Food falls by one every six seconds. At zero food, you lose 1 HP every three seconds. Bring a fish within 3 meters of a lit fire and tap **Cook**, or stand within 2.5 meters of the brick oven and tap **Bake**. Each fish supplies two meals, plus one for quality 3–5 or two for quality 6. The oven and Lucky creel bonuses stack.

Meals go straight into the shared camp supply. Anyone within 4 meters of the fire can tap **Eat** for up to 60 food and 10 HP. Meals from gardens and chests work the same way.
