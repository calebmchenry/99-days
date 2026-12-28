extends SceneTree

var failed := false


func check(condition: bool, message: String) -> void:
	if not condition:
		printerr(message)
		failed = true


func _initialize() -> void:
	await process_frame
	var game := preload("res://main.tscn").instantiate()
	root.add_child(game)
	game._show_session({
		"phase": "game", "players": [1], "items": [], "pickupRadius": 1.5,
		"ponds": [{"x": 0, "z": -20, "tier": 1, "radius": 4}],
		"inventory": {"wood": 0, "stone": 1},
		"workbench": {"x": -2, "z": 3.5, "radius": 3, "tier": 1,
			"built": ["fishing_pole", "map"],
			"recipes": [{"id": "fishing_pole", "tier": 1, "wood": 2, "stone": 0}]}
	})
	var world = game.clearing
	world.set_physics_process(false)
	world.player.position.z = -15.5
	var pad = world.controls
	var rig = world.fishing
	var actions := []
	rig.request.connect(func(kind, target): actions.append([kind, target]))
	pad._touch(1, pad._slot_center(1), true)
	world._physics_process(0.1)
	check(rig.marker.visible and rig.rod.visible, "Selecting pole should show aim")
	pad._touch(1, pad.action_center, true)
	pad._touch(1, pad.action_center, false)
	check(actions[0][0] == "cast" and absf(actions[0][1].z + 20) < 0.2, "Cast follows camera")
	rig.sync({"state": "cast", "x": 0, "z": -20})
	world.controls.movement = Vector2.UP
	world._physics_process(0.5)
	check(world.player.position.z > -16, "Stop at shore")
	check(rig.bobber.visible and rig.bobber.position.z == -20, "Bobber stays at target")
	rig.sync({"state": "bite"})
	check(rig.alert.visible and rig.chime.playing, "Bite should show ! and play a sound")
	pad._touch(1, pad.action_center, true)
	check(actions[1][0] == "hook", "Tap again to hook")
	rig.sync({"state": "idle"})
	world.sync_items([{"id": 9, "kind": "fish", "quality": 4, "x": 0.8, "z": -15.5,
		"origin": {"x": 0, "z": -20, "time": 0}}], 1.5, 350)
	world._physics_process(0.01)
	check(world.drops[9].position.y > 1.5, "Fish should arc out of the pond")
	world.drops[9].get_meta("catch").landed_at = 0
	world._physics_process(0.01)
	check(world.drops[9].position.distance_to(world.player.position) < 1.5, "Land at feet")
	pad.movement = Vector2.ZERO
	world.yaw = PI / 2
	world.pitch = -0.15
	world._physics_process(0.01)
	check(is_equal_approx(rig.target.x, -9), "Turning and tilting up changes the cast and caps its range")
	pad._touch(1, pad.action_center, false)
	pad._touch(1, pad._slot_center(0), true)
	check(actions.back()[0] == "cancel", "Putting away the pole cancels fishing")
	# Let the audio thread finish the bite cue before tearing down the scene.
	await create_timer(rig.chime.stream.get_length() + 0.15).timeout
	game.queue_free()
	await create_timer(0.4).timeout
	quit(1 if failed else 0)
