extends SceneTree

func _initialize() -> void:
	await process_frame
	var game := preload("res://main.tscn").instantiate()
	root.add_child(game)
	var session := JSON.parse_string('{"phase":"game","players":[1],"pickupRadius":1.5,
		"items":[{"id":0,"kind":"wood","x":1.2,"z":2.6},{"id":1,"kind":"stone","x":2.4,"z":4}],
		"inventory":{"wood":0,"stone":0}}') as Dictionary
	game._show_session(session)
	var world = game.clearing
	world.set_physics_process(false)
	var requests := []
	world.pickup_requested.connect(func(pos): requests.append(pos))
	world._physics_process(0.1)
	if not world.controls.slots.is_empty() or not requests.is_empty() or world.drops.size() != 2:
		printerr("Spawn should be outside pickup range")
		quit(1)
		return
	world.controls.movement = Vector2.UP
	world._physics_process(0.4)
	if requests != [Vector2(0, 3)] or world.controls.inventory.wood != 0:
		printerr("Walking nearby should request pickup and wait for confirmation")
		quit(1)
		return
	session.items.pop_front()
	session.inventory = {"wood": 1, "stone": 0}
	game._show_session(session)
	await process_frame
	if world.drops.keys() != [1] or world.controls.inventory.wood != 1 or world.controls.pickup_text != "+1 Wood":
		printerr("Confirmation should remove the log and update the HUD")
		quit(1)
		return
	world.controls.set_inventory({"wood": 0, "stone": 0})
	world.controls.set_inventory({"wood": 0, "stone": 1})
	world.controls.set_inventory({"wood": 1, "stone": 2})
	if world.controls.SLOT_COUNT != 8 or world.controls.slots != ["stone", "wood"]:
		printerr("Stacks should fill eight available slots in pickup order")
		quit(1)
		return
	quit()
