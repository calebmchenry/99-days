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
	var session := {"phase": "game", "players": [1], "fireTier": 1}
	game._show_session(session)
	var world = game.clearing
	world.set_physics_process(false)
	world.controls.movement = Vector2(1, 1).normalized()
	var previous := 0.0
	for tier in range(1, world.MAX_TIER + 1):
		session.fireTier = tier
		game._show_session(session)
		var dots: MultiMesh = world.safe_ring.multimesh
		check(dots.instance_count > 0, "Safe area must be marked")
		check(world.safe_radius == 10.0 + tier - 1, "Safe radius grows one meter per tier")
		# The headless dummy renderer does not store instance transforms.
		if DisplayServer.get_name() != "headless":
			for i in dots.instance_count:
				var pos := dots.get_instance_transform(i).origin
				check(is_equal_approx(Vector2(pos.x, pos.z).length(), 10.0 + tier - 1), "Safe ring radius")
		var radius: float = world.reveal_radius
		check(radius == previous + 30.0, "Each tier must add 30 meters")
		check(world.rings.size() == tier, "Build each ring on first reveal")
		check(world.fog.get_shader_parameter("radius") == radius, "Fog must track fire tier")
		for i in world.rings.size():
			check(world.rings[i].visible == (i < tier), "Only revealed scenery should be visible")
		for i in 80:
			world._physics_process(0.1)
		var feet: Vector3 = world.player.position
		check(is_equal_approx(feet.length() + world.PLAYER_RADIUS, radius), "Walk to new edge")
		world._jump()
		world._physics_process(0.1)
		check(world.player.position.y > 0, "Jump at edge")
		check(is_equal_approx(world.player.position.slide(Vector3.UP).length(), feet.length()), "Cannot jump past fog")
		previous = radius
	session.fireTier = 1
	session.mapTier = 5
	game._show_session(session)
	check(world.reveal_radius == 150 and world.safe_radius == 10, "Open forest preserves camp safety")
	var wolf := {"id": 0, "kind": "wolf", "x": 100, "z": 1, "chasing": false}
	var bear := {"id": 1, "kind": "bear", "x": 103, "z": 3, "chasing": true}
	world.sync_animals([wolf, bear])
	check(world.animals.size() == 2 and world.threat == "Bear", "Warn about the pursuing animal")
	check(world.animals[1].scale.x > world.animals[0].scale.x, "Bears are larger")
	wolf.x = 101
	world.sync_animals([wolf])
	world._physics_process(0.1)
	check(world.animals[0].position.x > 100 and world.animals[0].position.x < 101, "Smooth pursuit")
	check(world.animals.size() == 1 and world.threat == "", "Clear warning after escape")
	var deer := {"id": -1, "kind": "deer", "x": 104, "z": 3, "chasing": true}
	world.sync_animals([deer, bear])
	check(world.threat == "Deer", "Prioritize the deer warning")
	deer.chasing = false
	deer.x = 106
	world.sync_animals([deer])
	world._physics_process(0.1)
	check(world.threat == "" and world.animals[-1].position.x > 104, "Show retreat without warning")
	world.sync_animals([])
	check(world.animals.is_empty(), "Remove distant animals")
	world.player.position = Vector3(3, 0, 0)
	world.controls.movement = Vector2.ZERO
	deer.watching = true
	deer.x = 0
	deer.z = -24
	world.sync_animals([deer])
	var visitor: Node3D = world.animals[-1]
	check(visitor.basis.z.dot(visitor.position.normalized()) > 0.99, "Face the camp even before the first step")
	deer.z = -11.8
	world.sync_animals([deer])
	for i in 60:
		world._physics_process(1.0 / 60)
	check(visitor.position.length() < 12 and visitor.position.length() > 11, "Stop beyond the dotted ring")
	var head: Node3D = visitor.get_meta("head")
	check(absf(head.rotation.y) > 0.1, "The watcher looks toward a camper")
	session.fireTier = 5
	game._show_session(session)
	check(visitor.position.length() > 15, "Expanding fire moves the deer before another wildlife packet arrives")
	world._physics_process(0.1)
	check(visitor.position.length() > 15, "Old movement samples cannot pull it into the firelight")
	quit(1 if failed else 0)
