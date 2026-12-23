extends SceneTree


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
	game._show_session(session)
	var world = game.clearing
	var shop = world.shop
	var orders := []
	shop.craft.connect(func(id): orders.append(id))
	await physics_frame
	await process_frame
	click(shop.prompt)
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
	shop._toggle(false)
	world.player.position.z = 9
	world._physics_process(0.1)
	if not world.controls.visible or shop.prompt.visible:
		printerr("Walking away should hide the prompt")
		quit(1)
		return
	quit()
