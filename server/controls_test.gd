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
	var requests := []
	pad.drop_requested.connect(func(kind): requests.append(kind))
	pad.set_inventory({"wood": 2, "stone": 1})
	touch(4, pad._slot_center(0))
	touch(4, pad._slot_center(0), false)
	check(pad.selected == "wood" and pad.camera_fingers.is_empty(), "Tap selects a stack")
	touch(4, pad.action_center)
	pad._process(0.1)
	touch(4, pad.action_center, false)
	check(requests.is_empty() and not pad.is_processing(), "Early release cancels")
	touch(4, pad.action_center)
	drag(4, pad.jump_center)
	check(not pad.is_processing(), "Sliding away cancels")
	touch(4, pad.jump_center, false)
	touch(4, pad.action_center)
	touch(5, pad._slot_center(1))
	check(not pad.is_processing() and pad.selected == "stone", "Changing selection cancels")
	touch(4, pad.action_center, false)
	touch(5, pad._slot_center(1), false)
	touch(4, pad.action_center)
	pad.hold_started -= 3000
	pad._process(0.1)
	check(requests == ["stone"] and not pad.is_processing(), "One drop per completed hold")
	pad.set_inventory({"wood": 2, "stone": 0})
	check(pad.selected == "", "Emptying the stack clears the action")
	var swings := []
	pad.swing.connect(func(kind): swings.append(kind))
	var tools := ["axe", "pickaxe", "shovel"]
	pad.set_inventory({"wood": 2}, tools)
	for i in tools.size():
		var slot: Vector2 = pad._slot_center(i + 1)
		touch(4, slot)
		touch(4, slot, false)
		touch(4, pad.action_center)
		check(pad.swing_id == 4 and not pad.is_processing(), "Swing never starts a drop hold")
		touch(4, pad.action_center, false)
		check(pad.swing_id == -1 and pad.selected == tools[i], "Release keeps tool selected")
	check(swings == tools and requests == ["stone"], "Each tool swings once without dropping")
	touch(4, pad._slot_center(0))
	touch(4, pad._slot_center(0), false)
	touch(4, pad.action_center)
	check(pad.is_processing() and swings == tools, "Selecting wood restores Drop")
	touch(4, pad.action_center, false)
	quit(1 if failed else 0)
