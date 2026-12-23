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
	quit(1 if failed else 0)
