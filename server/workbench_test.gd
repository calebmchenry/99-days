extends SceneTree


func touch(pos: Vector2) -> void:
	for pressed in [true, false]:
		var event := InputEventScreenTouch.new()
		event.position = pos
		event.pressed = pressed
		root.push_input(event, true)


func click(button: Button) -> void:
	for pressed in [true, false]:
		var event := InputEventMouseButton.new()
		event.button_index = MOUSE_BUTTON_LEFT
		event.position = button.get_global_rect().get_center()
		event.pressed = pressed
		root.push_input(event, true)


func _initialize() -> void:
	await process_frame
	var game := preload("res://main.tscn").instantiate()
	root.add_child(game)
	var session := {
		"phase": "game", "players": [1], "items": [], "pickupRadius": 1.5,
		"inventory": {"wood": 3, "stone": 1},
		"workbench": {"x": -2, "z": 3.5, "radius": 3, "tier": 1, "built": [], "recipes": []}
	}
	for id in ["map", "axe", "upgrade", "bed", "pickaxe", "shovel"]:
		session.workbench.recipes.append({"id": id, "tier": 2 if id == "bed" else 1, "wood": 1, "stone": 0})
	session.workbench.recipes.append({"id": "brick_oven", "tier": 2, "wood": 0, "stone": 1, "clay": 4})
	session.mounds = [{"id": 0, "x": 12, "z": 0, "clay": 6}]
	game._show_session(session)
	var world = game.clearing
	var shop = world.shop
	var orders := []
	shop.craft.connect(func(id): orders.append(id))
	await physics_frame
	await process_frame
	var pad = world.controls
	if pad.nearby_label != "Build" or pad.selected != "":
		printerr("Build should appear near the bench with empty hands")
		quit(1)
		return
	touch(pad._slot_center(0))
	touch(pad.nearby_center)
	if pad.selected != "wood" or pad.is_processing() or not orders.is_empty():
		printerr("Build should preserve the selection without dropping or crafting")
		quit(1)
		return
	await process_frame
	await process_frame
	if not shop.panel.visible or world.controls.visible or not shop.buttons.bed.disabled:
		printerr("Opening the shop should suspend movement and lock tier 2")
		quit(1)
		return
	click(shop.buttons.map)
	if orders != ["map"] or shop.panel.size.x > shop.size.x:
		printerr("Shop must fit the viewport and send one order per click")
		quit(1)
		return
	session.workbench.built = ["map", "upgrade", "axe"]
	session.workbench.tier = 2
	game._show_session(session)
	if world.controls.slots != ["wood", "stone", "axe"]:
		printerr("Only tools should appear alongside supplies")
		quit(1)
		return
	if not shop.mapped or not shop.buttons.map.disabled or shop.buttons.bed.disabled:
		printerr("Shared builds should update the open shop")
		quit(1)
		return
	if not shop.buttons.brick_oven.disabled or world.mounds[0].scale.x != 1.0:
		quit(1)
		return
	session.inventory.clay = 4
	for clay in [5, 4, 3, 2, 1]:
		session.mounds[0].clay = clay
		game._show_session(session)
		if world.mounds[0].scale.x != [0, 0.5, 0.5, 0.75, 0.75, 1.0][clay]:
			quit(1)
			return
	if shop.buttons.brick_oven.disabled or "0 wood" in shop.buttons.brick_oven.text:
		quit(1)
		return
	session.mounds = []
	session.workbench.built.append("brick_oven")
	game._show_session(session)
	if not world.mounds.is_empty() or not world.oven or not shop.buttons.brick_oven.disabled:
		quit(1)
		return
	shop._toggle(false)
	if pad.nearby_label != "Build" or pad.selected != "wood":
		quit(1)
		return
	world.player.position.z = 9
	world._physics_process(0.1)
	touch(pad.nearby_center)
	if not pad.visible or pad.nearby_action.is_valid() or shop.panel.visible:
		printerr("Walking away should hide the prompt")
		quit(1)
		return
	session.items = [{"id": 0, "kind": "stone", "x": 0, "z": 10, "smallRock": true}]
	session.boulders = [{"id": 0, "x": 35, "z": 0, "stone": 6}]
	session.mapTier = 2
	game._show_session(session)
	var requests := []
	world.pickup_requested.connect(func(_pos): requests.append("pickup"))
	world.collect_requested.connect(func(_pos): requests.append("collect"))
	world._physics_process(0.1)
	if pad.nearby_label != "Collect" or not requests.is_empty():
		printerr("Ground rocks should wait for Collect")
		quit(1)
		return
	touch(pad.nearby_center)
	if requests != ["collect"] or pad.selected != "wood":
		printerr("Collect should preserve the equipped item")
		quit(1)
		return
	session.items = []
	session.boulders[0].stone = 2
	game._show_session(session)
	world._physics_process(0.1)
	if pad.nearby_action.is_valid() or world.boulders[0].scale.x != 0.5:
		quit(1)
		return
	session.boulders = []
	game._show_session(session)
	if not world.boulders.is_empty():
		quit(1)
		return
	quit()
