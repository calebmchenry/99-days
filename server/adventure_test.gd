extends SceneTree

var failed := false


func check(condition: bool, message: String) -> void:
	if not condition:
		printerr(message)
		failed = true


func touch(pos: Vector2) -> void:
	for pressed in [true, false]:
		var event := InputEventScreenTouch.new()
		event.position = pos
		event.pressed = pressed
		root.push_input(event, true)


func _initialize() -> void:
	await process_frame
	var game := preload("res://main.tscn").instantiate()
	root.add_child(game)
	game._show_session({"phase": "lobby", "id": 1, "leader": 1, "players": [1, 2]})
	check(game.mode_button.visible and game.short_run, "Leader can start a short playtest")
	game.mode_button.pressed.emit()
	check(not game.short_run, "Leader can choose the long run")
	var camp := {
		"fuel": 0, "capacity": 270, "logs": 0, "nextTier": 8, "chops": 3, "short": true,
		"days": 0, "nights": 0, "gain": 1, "milestone": 0, "event": "deer",
		"bandages": 2, "meals": 0, "rescued": 0, "cooked": 0, "chests": 0,
		"gear": [], "structures": [], "sheltered": false,
	}
	var session := {
		"phase": "game", "players": [1, 2], "id": 1, "health": 100, "hunger": 75,
		"team": [{"id": 1, "x": 0, "y": 0, "z": 5, "yaw": 0}, {"id": 2, "x": -2, "y": 0, "z": 4, "yaw": 0}],
		"camp": camp, "fireTier": 1, "trees": [{"x": 0, "z": -12}], "sites": [],
		"items": [], "inventory": {"wood": 0, "stone": 0}, "pickupRadius": 1.5,
		"workbench": {"x": -2, "z": 3.5, "radius": 3, "tier": 1, "built": ["axe"],
			"recipes": [{"id": "wall", "tier": 1, "wood": 2, "place": true}]}
	}
	game._show_session(session.duplicate(true))
	var world = game.clearing
	world.set_physics_process(false)
	var pad = world.controls
	var hud = world.hud
	var requests := []
	world.interact.connect(func(kind, extra): requests.append([kind, extra]))
	game._update_cycle(0)
	world._physics_process(0.1)
	await process_frame
	check(world.exposed and not world.safe_ring.visible and not world.fire.light.visible, "Cold fire offers no safety")
	check(world.hunger == 75 and pad.selected == "axe" and world.axe.visible, "Equip the starter axe")
	check(world.teammates.keys() == [2] and world.poses.size() == 1, "Render only other players")
	check(world.player_color(1) != world.player_color(2), "Different teammate colors")
	world.pose_update({"id": 2, "x": -1, "y": 1, "z": 5, "yaw": 1.5})
	world._physics_process(0.04)
	check(world.teammates[2].position.y > 0 and world.teammates[2].position.y < 1, "Interpolate teammate jumps")
	touch(pad.map_center)
	check(hud.expanded and not pad.visible, "Map opens without a crafted supply map")
	touch(Vector2(200, 150))
	check(not hud.expanded and pad.visible, "Map returns to movement")
	world.player.position.z = -11
	world._physics_process(0.02)
	touch(pad.action_center)
	check(world.swing_time > 0, "Swing the axe at a tree")
	session.trees[0].regrow = 540
	session.inventory.wood = 4
	session.team.pop_back()
	game._show_session(session.duplicate(true))
	world._physics_process(0.02)
	check(pad.nearby_label == "Plant" and world.teammates.is_empty(), "Tree fell and teammate left")
	touch(pad.nearby_center)
	check(requests.back() == ["plant", {}], "Plant at the stump")
	world.player.position.z = -12
	world._physics_process(0.01)
	check(world.player.position.z == -12, "Stump does not block walking")
	world.player.position.z = 1
	world._physics_process(0.01)
	check(pad.nearby_label == "Light", "Offer light near a cold fire")
	touch(pad.nearby_center)
	check(requests.back() == ["feed", {}], "Send one feed request")
	camp.fuel = 270
	camp.logs = 4
	game._show_session(session.duplicate(true))
	world._physics_process(0.01)
	check(pad.nearby_label == "Boost" and hud._hint(camp) == "4 more logs to open the woods", "Full fire still needs another pine")
	camp.logs = 7
	check(hud._hint(camp) == "1 more log to open the woods", "Show the final log before an upgrade")
	camp.logs = 8
	camp.nextTier = 20
	camp.capacity = 315
	camp.meals = 2
	session.fireTier = 2
	session.inventory.fish = 1
	session.trees.append({"x": 0, "z": 52})
	session.ponds = [{"x": 0, "z": 40, "radius": 4, "tier": 2}]
	session.sites = [
		{"id": 0, "kind": "cabin", "x": 36, "z": 0, "tier": 2},
		{"id": 1, "kind": "rabbit", "name": "Pip", "x": 46, "z": 0, "tier": 2},
		{"id": 2, "kind": "cache", "x": 0, "z": -40, "tier": 2},
	]
	game._show_session(session.duplicate(true))
	world._physics_process(0.05)
	check(world.fire.light.visible and not world.exposed and world.reveal_radius == 60, "Light and unlock the next ring")
	check(world.trees.size() == 2 and world.ponds.size() == 1 and world.outposts.places.size() == 3, "Reveal incoming scenery")
	check(pad.nearby_label == "Feed" and pad.extra_actions.keys() == ["Cook", "Eat"], "Expose all three camp actions")
	for i in 2:
		check(pad._extra_rect(i).position.y >= 130, "Keep meal buttons clear of the top HUD")
		touch(pad._extra_rect(i).get_center())
	check(requests.slice(-2) == [["cook", {}], ["eat", {}]], "Shared dinner actions")
	world.player.position = Vector3(36, 0, 0)
	world._physics_process(0.01)
	touch(pad.nearby_center)
	check(not world.outposts.places["cabin0"].get_meta("roof").visible, "Cut away the roof at the chest")
	check(requests.back() == ["visit", {"id": 0}], "Open a cabin chest")
	world.player.position.x = 46
	world._physics_process(0.01)
	touch(pad.nearby_center)
	check(world.outposts.places["cabin0"].get_meta("roof").visible, "Restore the roof after leaving")
	check(pad.nearby_label == "Rescue" and requests.back() == ["visit", {"id": 1}], "Rescue the lost rabbit")
	session.sites[1].carrier = 1
	game._show_session(session.duplicate(true))
	world._physics_process(0.01)
	check(world.outposts.followers[1].position.distance_to(world.player.position) < 1, "Carry the rabbit visibly")
	world.player.position = Vector3(-2, 0, 3.5)
	world._physics_process(0.01)
	touch(pad.nearby_center)
	world.shop.buttons.wall.pressed.emit()
	world._physics_process(0.02)
	check(not world.shop.panel.visible and pad.building == "wall" and not pad.can_place, "Preview placement before spending wood")
	world.player.position = Vector3(0, 0, -5)
	world._physics_process(0.02)
	check(pad.can_place and pad.nearby_label == "Place", "Open ground near the ring permits building")
	touch(pad.nearby_center)
	check(requests.back()[0] == "craft" and requests.back()[1].id == "wall" and requests.back()[1].targetZ < -7, "Place ahead of the player")
	touch(pad.action_center)
	check(pad.building == "" and not world.outposts.preview, "Cancel placement")
	for kind in ["trap", "wall", "shelter", "garden"]:
		camp.structures.append({"kind": kind, "x": 7, "z": 0, "id": camp.structures.size()})
	session.items = [{"id": 10, "playerId": 2, "kind": "body", "x": 0, "z": 16}]
	game._show_session(session.duplicate(true))
	world.player.position.z = 16
	world._physics_process(0.01)
	check(world.outposts.places.size() == 7 and pad.extra_actions.has("Bandage"), "Shared builds and field rescue")
	touch(pad._extra_rect(0).get_center())
	check(requests.back() == ["bandage", {}], "Bandage action is available alongside Carry")
	camp.nights = 1
	camp.days = 2
	camp.short = false
	camp.event = "rain"
	game._show_session(session.duplicate(true))
	game._update_cycle(270000)
	check(game.heading == "Day 3" and hud.celebrate_until > Time.get_ticks_msec(), "Bonus day counter and shared sunrise")
	game._update_cycle(451000)
	await process_frame
	game._show_session({"phase": "won", "daysSurvived": 99, "camp": camp})
	check(game.clearing == null and game.heading == "Sunrise!" and game.action.visible, "Finish on a victory screen")
	quit(1 if failed else 0)
