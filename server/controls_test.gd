extends SceneTree
var failed := false


func touch(id: int, pos: Vector2, pressed := true) -> void:
	var event := InputEventScreenTouch.new()
	event.index = id
	event.position = pos
	event.pressed = pressed
	root.push_input(event, true)


func drag(id: int, pos: Vector2) -> void:
	var event := InputEventScreenDrag.new()
	event.index = id
	event.position = pos
	root.push_input(event, true)


func check(condition: bool, message: String) -> void:
	if not condition:
		printerr(message)
		failed = true


func _initialize() -> void:
	await process_frame
	var game := preload("res://main.tscn").instantiate()
	root.add_child(game)
	game._show_session({"phase": "game", "players": [1]})
	var world = game.clearing
	world.set_physics_process(false)
	var pad = world.controls
	touch(0, pad.stick_center)
	drag(0, pad.stick_center + Vector2.UP * 90)
	check(pad.movement == Vector2.UP, "Joystick should clamp to full speed")
	touch(1, Vector2(100, 100))
	drag(1, Vector2(100 + PI / 0.016, 120))
	touch(2, pad.jump_center)
	world._physics_process(0.1)
	check(is_equal_approx(world.player.position.x, 0.5), "Forward should follow camera yaw")
	check(world.player.position.y > 0, "Jump while moving")
	touch(2, pad.jump_center, false)
	var speed: float = world.vertical_speed
	touch(2, pad.jump_center)
	check(world.vertical_speed == speed, "Cannot jump again midair")
	touch(3, Vector2(200, 120))
	drag(3, Vector2(50, 120))
	check(world.distance == 3.0, "Pinch out should stop at the near limit")
	drag(3, Vector2(290, 120))
	check(world.distance == 10.0, "Pinch in should stop at the far limit")
	touch(3, Vector2.ZERO, false)
	drag(1, pad.stick_center)
	check(pad.movement == Vector2.UP and world.pitch < -0.5, "Orbit should resume independently")
	touch(0, Vector2.ZERO, false)
	check(pad.movement == Vector2.ZERO, "Release should stop movement")
	for i in 60:
		world._physics_process(1.0 / 60)
	check(world.player.position.y == 0, "Player should land")
	root.focus_exited.emit()
	check(pad.camera_fingers.is_empty() and pad.jump_id == -1, "Focus loss should reset touches")
	quit(1 if failed else 0)
