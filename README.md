# 99 Days

99 Days is a cooperative forest survival game inspired by *99 Nights in the Forest*. The goal is to survive 99 nights together, with responsive touch controls, predictable movement, and a shared world that stays in sync for everyone.

## How a session should work

1. One person starts a local server on a computer.
2. Everyone connects to the same Wi-Fi. Players open the server's local address in a browser on an iPad or phone.
3. Players join the same forest, gather supplies by day, and defend their camp at night.

The plan is for the local server to serve the web game and run the shared session. Players should be able to join without installing an app or using an external game service.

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
4. Tap **Join** on one device. That player becomes the lobby leader. Tap **Join** on the other device and check that both screens list both players. Only the leader should see **Start**.
5. Tap **Start** and check that both devices show **Day 1** with two players at camp. The shared clock starts at **3:00**.
6. Walk toward a tree and pick up a floating log. Check that it disappears on both devices and only one Wood count increases. Try tapping **Collect** at the same small rock on both devices. Only one player should get the stone.
7. Watch for dusk in the last 20 seconds of the day. At nightfall, both screens should show **Night 1** and count down from **1:30**. Dawn fills the last 20 seconds of the night. **Day 2** starts 4 minutes and 30 seconds after Start.

If the leader leaves before starting, the next player becomes leader. Late arrivals enter an active game immediately. During a run, keep the game tab open if Wi-Fi drops. The game retries automatically, and teammates can see who is offline. For 60 seconds after the server detects a disconnect, you keep your player number, health, and supplies. Living players return beside the fire. The clock keeps running even if everyone briefly disconnects. Closing all tabs resets an active run once the last reservation expires. Reloading the page or reconnecting after the timeout joins as a new player.

Stop the server with Ctrl+C. Use `make web` to rebuild while serving, then reload the browsers. Use `make serve` to serve an existing build or `make test` to export and test touch controls, the day/night cycle, asset delivery, multiplayer lobby, and item collection.

## Controls

- Drag the lower-left joystick to move relative to the camera. Push farther to move faster.
- Drag outside the buttons to orbit the pill. Pinch with two fingers outside the buttons to zoom. You can keep moving while adjusting the camera.
- Tap the lower-right arrow to jump. Land before jumping again.
- Tap the axe, shovel or pickaxe to show **Swing** above Jump. Swing the shovel near a clay mound to dig. Swing the pickaxe near a large rock to mine stone. The axe gives button feedback only. Everyone gets a copy of each tool, and tools stay in the inventory for the run.
- Tap a wood, clay or stone stack to select it. Hold **Drop** above Jump for 3 seconds to leave one item in front of you. Release early or slide off to cancel. Teammates can collect it immediately. You can collect it again after 2 seconds, so move away to leave it behind.
- On desktop, use the arrow keys, mouse drag, scroll wheel, and Space.

## Surviving the night

Everyone starts with 100 HP. At night, standing outside the dotted campfire circle costs 5 HP per second. Step back inside to stop taking damage. Health carries over at sunrise.

Every 15 seconds after nightfall, if no deer is active, one upright deer picks a random living player outside the circle. It appears 10 meters away and runs a little faster than you. A hit costs 20 HP, with 1.5 seconds between hits. Reach the circle and it runs back into the forest and disappears. It also retreats if its target dies or disconnects. Sunrise ends the hunt.

At zero HP your body stays where you fell. A teammate can walk within 1.5 meters and tap **Carry** to put it in their inventory. While carried, your camera follows your rescuer until they drop you. Select **Body** and hold **Drop** for three seconds to place it one meter ahead, inside the campfire circle. You return at sunrise with full health and your supplies. Bodies still in inventory or outside the circle must wait for another sunrise. If the rescuer dies, any bodies they were carrying fall beside them.

When nobody is left alive, everyone sees how many sunrises the team reached. Any player can tap **Restart** to put everyone back at Day 1 with full health and fresh supplies. **Quit** disconnects just that player and returns them to the title screen.

## Forests

Each run starts with 450 randomly placed trees. The server keeps trunks at least 10 meters apart and outside the initial safe circle. Everyone gets the same layout, including late arrivals. Restart generates a new forest.

Trees drop 1–3 logs each on Day 1. At sunrise, a tree drops another 1–3 only if all its previous wood has been collected. Try clearing one tree and leaving one log at another, then check both on Day 2.

## Wildlife

All five forest tiers are open from the start. Wolves and bears hunt day and night. Animal density increases with distance from camp, even after accounting for the larger outer rings.

| Forest tier | Distance from camp | Wolves | Bears |
| --- | --- | ---: | ---: |
| 1 | 0–30 m | 0 | 0 |
| 2 | 30–60 m | 4 | 0 |
| 3 | 60–90 m | 10 | 0 |
| 4 | 90–120 m | 14 | 7 |
| 5 | 120–150 m | 9 | 27 |

Wolves and bears chase the nearest living player within 10 meters and turn back if drawn more than 15 meters from home. Run at full speed toward camp to escape. Bears stop chasing inside 90 meters and wolves stop inside 30 meters. A wolf bite costs 10 HP and a bear hit costs 25 HP. Each animal can hit once every 1.5 seconds. Night exposure still applies.

## Gathering supplies

In forest tier 1, walk within 1.5 meters of a small rock near camp and tap **Collect** for one stone. Large rocks in tiers 2–5 shrink after two and four pickaxe hits and disappear on the sixth. Each hit releases one floating stone for either player.

Walk within 1.5 meters of floating wood, clay or stone to collect it automatically. The eight inventory slots start empty and expand to nine if needed for a rescue. Each new resource fills the next slot, and repeat pickups stack there. The server checks the reported ground position and awards each item once. If you stay disconnected for 60 seconds, your supplies return to their last pickup spots.

## Workbench

Walk within 3 meters of the table beside spawn and tap **Build** above and to the left of Jump. Build appears even with an empty hand and leaves your selected item action available. Scroll to see all recipes. Tap a highlighted recipe to spend your own materials. Each build applies to the whole camp until restart, including anyone who joins later. The clock keeps running while the shop is open.

| Tier | Build | Wood | Stone | Clay | Effect |
| --- | --- | ---: | ---: | ---: | --- |
| 1 | Map | 1 | 0 | 0 | Shows you in green, fire in orange, logs in gold, clay in coral and stones in blue. |
| 1 | Axe | 2 | 1 | 0 | Adds a selectable tool to every inventory. |
| 1 | Fishing pole | 2 | 0 | 0 | Lets everyone cast at ponds. |
| 1 | Upgrade to tier 2 | 3 | 1 | 0 | Unlocks the bed, pickaxe, shovel and brick oven. |
| 2 | Bed | 4 | 0 | 0 | Restores up to 25 HP at sunrise for each survivor inside the safe circle. |
| 2 | Pickaxe | 2 | 1 | 0 | Swing within 2.5 meters of a large rock to mine one stone. |
| 2 | Shovel | 1 | 1 | 0 | Swing within 2.5 meters of a red mound to knock out one clay. |
| 2 | Brick oven | 0 | 1 | 4 | Places a shared oven at camp. |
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

## Campfire

The dotted circle marks the campfire’s 10-meter safe area. The fire stays at tier 1 until campfire upgrades are implemented. Forest tiers measure distance independently of fire upgrades. Fog stops players at 150 meters, even when jumping.

Each browser controls its own pill locally. The server tracks player positions for wildlife and exposure, but other players’ pills are not yet visible.

## First playable milestone

Test one full day and night with two people on the same Wi-Fi, one on an iPad and one on a phone. Both players should be able to join from a browser, collect wood, feed the same campfire, and see the sun rise together.
