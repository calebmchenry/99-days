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
	var session := {"phase": "game", "players": [1, 2], "living": 2, "health": 100}
	game._show_session(session)
	var world = game.clearing
	world.set_physics_process(false)
	var crossings := []
	world.safety_changed.connect(func(pos): crossings.append(pos))
	world.player.position.z = 10
	world.controls.movement = Vector2.DOWN
	world._physics_process(0.2)
	world._physics_process(0.2)
	world.controls.movement = Vector2.UP
	world._physics_process(0.4)
	check(crossings == [Vector2(0, 11), Vector2(0, 10)], "Report only safe ring crossings")
	session.health = 25
	game._show_session(session)
	check(game.health == 25 and game.clearing == world, "Damage should preserve the world")
	session.token = "test"
	session.offline = [2]
	session.players = [1]
	game._show_session(session)
	check(game._connection_status() == "Player 2 offline", "Show the missing teammate")
	session.offline = []
	session.players = [1, 2]
	game._show_session(session)
	check(game._connection_status() == "Player 2 returned to the fire", "Announce a return")
	world.player.position.z = 20
	game._disconnected()
	check(game.clearing == null and game.retry_at > 0, "Stop movement and retry on disconnect")
	await process_frame
	game._show_session(session)
	check(game.clearing.player.position == Vector3(0, 0, 5), "Respawn by the fire")
	check(game.health == 25 and game._connection_status() == "Back at the fire", "Resume with saved HP")
	session.health = 0
	session.living = 1
	game._show_session(session)
	await process_frame
	check(game.heading == "Need help" and game.clearing == null, "Stop playing on death")
	check(not game.action.visible and not game.quit_button.visible, "Wait for teammate")
	session.rescue = "carried"
	session.carrier = {"id": 2, "x": 4, "y": 0, "z": 13, "yaw": 0}
	game._show_session(session)
	world = game.clearing
	world.set_physics_process(false)
	check(world.player.position == Vector3(4, 0, 13), "Start at the rescuer")
	check(not world.controls.visible and not world.controls.is_processing_input(), "Disable play while carried")
	var requests := []
	world.pickup_requested.connect(func(pos): requests.append(pos))
	world.sync_items([{"id": 1, "kind": "wood", "x": 4, "z": 13}], 1.5)
	world.controls.movement = Vector2.RIGHT
	world._physics_process(0.1)
	check(world.player.position == Vector3(4, 0, 13) and requests.is_empty(), "No movement or pickups while watching")
	var initial_camera: Vector3 = world.camera.position
	world.follow_carrier({"id": 2, "x": 4, "y": 1, "z": 12, "yaw": 1.0})
	world._physics_process(0.05)
	check(world.player.position.z > 12 and world.player.position.z < 13, "Smooth carrier movement")
	check(world.camera.position != initial_camera and world.yaw > 0 and world.player.position.y > 0, "Follow turns and jumps")
	check((world.camera.position - world.camera.basis.z * world.distance).is_equal_approx(world.player.position + Vector3.UP * 1.1), "Keep camera centered")
	session.erase("carrier")
	game._show_session(session)
	check(game.clearing == null, "Stop following an offline carrier")
	session.carrier = {"id": 2, "x": 0, "y": 0, "z": 5, "yaw": 0}
	game._show_session(session)
	check(game.clearing.carrier_id == 2, "Resume following on reconnect")
	session.erase("carrier")
	session.rescue = "waiting"
	game._show_session(session)
	check(game.clearing == null and "bandage" in game.detail, "Explain both rescue options")
	session.health = 100
	session.living = 2
	game._show_session(session)
	check(game.clearing.player.position == Vector3(0, 0, 5), "Revive at camp")
	world = game.clearing
	world.set_physics_process(false)
	var carries := []
	var pickups := []
	world.carry_requested.connect(func(pos): carries.append(pos))
	world.pickup_requested.connect(func(pos): pickups.append(pos))
	world.player.position.z = 13
	var body := {"id": 1, "kind": "body", "playerId": 2, "x": 0, "z": 13}
	world.sync_items([body], 1.5)
	world._physics_process(0.1)
	var hud = world.controls
	check(hud.nearby_label == "Carry" and pickups.is_empty(), "Bodies require Carry")
	check(is_equal_approx(world.drops[1].position.y, world.PLAYER_RADIUS), "Body rests on ground")
	hud._touch(0, hud.nearby_center, true)
	check(carries == [Vector2(0, 13)], "Carry reports player position")
	world.sync_items([], 1.5)
	var supplies := {"stone": 1, "wood": 1, "fish": 1, "clay": 1}
	hud.set_inventory(supplies, hud.TOOLS)
	supplies.body = 1
	hud.set_inventory(supplies, hud.TOOLS)
	var full_count: int = supplies.size() + hud.TOOLS.size()
	hud._touch(1, hud._slot_center(full_count - 1), true)
	check(hud.selected == "body" and hud.slot_count == full_count, "Can select body with full inventory")
	var dropped := []
	hud.drop_requested.connect(func(kind): dropped.append(kind))
	hud._touch(2, hud.action_center, true)
	hud.hold_started -= hud.HOLD_MS
	hud._process(0)
	check(dropped == ["body"], "Hold Drop to place the body")
	body.z = 5
	world.player.position.z = 5
	world.sync_items([body], 1.5)
	world._physics_process(0.1)
	check(hud.nearby_label == "Revive" and pickups.is_empty(), "Help at camp costs no bandage")
	game._show_session({"phase": "lost", "daysSurvived": 1})
	check(game.detail == "You survived 1 day", "Count completed days")
	check(game.action.visible and game.action.text == "Restart" and game.quit_button.visible, "Offer both actions")
	session.health = 100
	session.living = 2
	game._show_session(session)
	check(game.clearing != null and game.health == 100 and not game.quit_button.visible, "Restart")
	game._show_session({"phase": "lost", "daysSurvived": 0})
	check(game.detail == "You survived 0 days", "First night loss")
	game.quit_button.pressed.emit()
	check(game.phase == "title" and game.action.text == "Join" and not game.is_processing(), "Quit without retry")
	quit(1 if failed else 0)
