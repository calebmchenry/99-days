extends SceneTree


func _initialize() -> void:
	var game := preload("res://main.tscn").instantiate()
	root.add_child(game)
	game.phase = "game"
	game.action.hide()
	for sample in [
		[0, "Day 1", "Nightfall in 3:00", 1.0],
		[160000, "Day 1", "Nightfall in 0:20", 1.0],
		[170000, "Day 1", "Nightfall in 0:10", 0.5],
		[179999, "Day 1", "Nightfall in 0:01", 0.0],
		[180000, "Night 1", "Sunrise in 1:30", 0.0],
		[250000, "Night 1", "Sunrise in 0:20", 0.0],
		[260000, "Night 1", "Sunrise in 0:10", 0.5],
		[270000, "Day 2", "Nightfall in 3:00", 1.0],
		[720000, "Night 3", "Sunrise in 1:30", 0.0],
	]:
		game._update_cycle(sample[0])
		if game.heading != sample[1] or game.countdown != sample[2] or not is_equal_approx(game.daylight, sample[3]):
			printerr("Unexpected cycle state at %d ms" % sample[0])
			quit(1)
			return
		await process_frame
	quit()
