extends Control

const CREAM := Color("fff1d6")
const GOLD := Color("ffbc63")
const MINT := Color("88efce")
const PINK := Color("ffafe3")
const ALERT := Color("ff806b")
const INK := Color("10232bee")
const EVENTS := {"deer": "Night deer", "rain": "Rainstorm", "raid": "North raid", "pack": "Eastern wolves"}

var world: Node3D
var ground := Vector2.ZERO
var yaw := 0.0
var expanded := false
var heading := ""
var countdown := ""
var status := ""
var night := false
var celebration := ""
var celebrate_until := 0
var last_dawn := -1


func _ready() -> void:
	world = get_parent()
	mouse_filter = MOUSE_FILTER_IGNORE
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	set_process_input(false)
	set_process(false)


func open() -> void:
	expanded = true
	world.controls.set_shopping(true)
	set_process_input(true)
	queue_redraw()


func _input(event: InputEvent) -> void:
	if (event is InputEventScreenTouch and event.pressed) or (event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT) or event.is_action_pressed("ui_cancel"):
		expanded = false
		get_viewport().set_input_as_handled()
		world.controls.set_shopping(false)
		set_process_input(false)
		queue_redraw()


func track(point: Vector2, facing: float) -> void:
	if ground != point or yaw != facing:
		ground = point
		yaw = facing
		queue_redraw()


func update_clock(title: String, timer: String, is_night: bool, message: String) -> void:
	heading = title
	countdown = timer
	night = is_night
	status = message
	var camp: Dictionary = world.camp
	if not camp.is_empty():
		if last_dawn >= 0 and camp.nights > last_dawn:
			celebration = "Sunrise!  +%d days" % camp.gain if camp.gain > 1 else "We made it to sunrise!"
			if camp.milestone >= 3:
				celebration = "%d days together!" % camp.milestone
			celebrate_until = Time.get_ticks_msec() + 4300
		last_dawn = int(camp.nights)
		set_process((night and camp.event == "rain") or Time.get_ticks_msec() < celebrate_until)
	queue_redraw()


func _process(_delta: float) -> void:
	if not night and Time.get_ticks_msec() >= celebrate_until:
		set_process(false)
	queue_redraw()


func _text(value: String, center: Vector2, width: float, height: int, color := CREAM) -> void:
	var font := ThemeDB.fallback_font
	while height > 11 and font.get_string_size(value, HORIZONTAL_ALIGNMENT_LEFT, -1, height).x > width:
		height -= 1
	var pos := center + Vector2(-width / 2, height * 0.35)
	draw_string_outline(font, pos, value, HORIZONTAL_ALIGNMENT_CENTER, width, height, 4, INK)
	draw_string(font, pos, value, HORIZONTAL_ALIGNMENT_CENTER, width, height, color)


func _bar(rect: Rect2, value: float, label: String, color: Color) -> void:
	draw_rect(rect, INK)
	draw_rect(Rect2(rect.position + Vector2.ONE * 2, Vector2((rect.size.x - 4) * value, rect.size.y - 4)), color)
	_text(label, rect.get_center(), rect.size.x - 4, 13)


func _hint(camp: Dictionary) -> String:
	if not world.controls.building.is_empty():
		return "Place %s on green ground · 6–11 m" % world.controls.building
	if world.controls.inventory.get("body", 0):
		return "Carry your friend into the lit circle" if camp.fuel else "Light the fire to revive your friend"
	if not world.fallen.is_empty():
		return "Help Player %d · Tap a rescue action" % world.fallen.playerId
	if world.threat == "Wolf" and night and camp.event in ["raid", "pack"] and ground.length() <= 18:
		return "Tap Swing to defend camp!"
	if not world.threat.is_empty():
		return "%s chasing you! Run home!" % world.threat
	if night and not camp.fuel:
		return "Fire out! Add wood at camp"
	if night and world.exposed:
		return "Losing warmth · Follow the fire arrow"
	for site in world.sites:
		if site.get("carrier") == world.local_id:
			return "Get %s to the lit fire" % site.name
	if world.controls.selected == "fishing_pole":
		match world.controls.fishing_state:
			"bite": return "Fish on! Tap Hook now"
			"cast": return "Wait for the bite"
		if not world.controls.inventory.get("fish", 0):
			return "Aim the ring at water · Tap Cast"
	if world.hunger <= 25:
		return "Hungry · Eat at camp" if camp.meals else "Hungry · Fish or find a chest"
	if not world.near_tree.is_empty():
		if world.near_tree.get("planted", false):
			return "Sapling planted · Grows in 45s"
		if world.near_tree.has("regrow"):
			return "Gather the logs · Plant a new pine"
		if world.controls.selected != "axe":
			return "Select your axe to chop this pine"
		return "Chop together · %d/%d hits" % [world.near_tree.get("hits", 0), camp.chops]
	if not camp.fuel:
		if world.controls.inventory.get("wood", 0):
			return "Bring wood to camp · Tap Light"
		return "Walk to a pine · Chop %d times" % camp.chops
	if night:
		match camp.event:
			"deer": return "The deer is watching from the trees"
			"rain": return "Shelter keeps the fire dry" if camp.sheltered else "Rain burns fuel twice as fast"
			"raid": return "Guard the fire · Axe the wolves"
			"pack": return "Wolves from the east · Use your axe"
	if camp.fuel <= 60:
		return "Low fire · Feed another log"
	if world.controls.inventory.get("fish", 0):
		return "Cook fish at the fire or oven"
	if world.fire_tier == 1 and camp.nextTier:
		var remaining := int(camp.nextTier - camp.logs)
		return "1 more log to open the woods" if remaining == 1 else "%d more logs to open the woods" % remaining
	if not world.near_site.is_empty():
		if world.near_site.kind == "rabbit":
			return "Take %s home · Tap Rescue" % world.near_site.name
		return "Tap Open for shared treasure"
	if camp.short and camp.nights == 2:
		if not camp.rescued:
			return "Save a rabbit · Pink diamond on map"
		if not camp.structures.any(func(s): return s.kind in ["wall", "trap"]):
			return "Build a wall north of the fire"
		return "Raid tonight · Guard the north side"
	if not camp.chests:
		return "Find the cabin · Gold square on map"
	if not camp.cooked and camp.nights < 2:
		return "Equip the pole · Cast at a pond" if world.controls.inventory.has("fishing_pole") else "Build a pole · Fish at a pond"
	if camp.rescued < world.fire_tier - 1:
		return "Save a rabbit · Pink diamond on map"
	if camp.nextTier:
		return "Logs to the next tier · %d" % (camp.nextTier - camp.logs)
	return "Stay fed · Guard the fire together"


func _arrow(point: Vector2, target: Vector2, tint: Color, label: String) -> void:
	var direction := (target - ground).normalized().rotated(yaw)
	if direction.is_zero_approx():
		direction = Vector2.DOWN
	var right := direction.orthogonal()
	var tip := point + direction * 12
	draw_rect(Rect2(point + Vector2(0, -11), Vector2(100, 22)), INK)
	draw_circle(point, 14, INK, true, -1, true)
	draw_colored_polygon(PackedVector2Array([tip, point - direction * 8 + right * 8, point - direction * 4,
		point - direction * 8 - right * 8]), tint)
	_text("%s %dm" % [label, ground.distance_to(target)], point + Vector2(58, 0), 85, 14, tint)


func _weather(camp: Dictionary) -> void:
	var time := Time.get_ticks_msec()
	if night and camp.event == "rain":
		draw_rect(Rect2(Vector2.ZERO, size), Color("4564a020"))
		for i in 60:
			var pos := Vector2(fposmod(i * 113.9 - time * 0.15, size.x), fposmod(i * 37.6 + time * 0.55, size.y))
			draw_line(pos, pos + Vector2(-3, 11), Color("cbeaff88"), 1.4)
	if time < celebrate_until:
		for i in 44:
			var pos := Vector2(fposmod(i * 85.63 + 12 * sin(i + time * 0.006), size.x), fposmod(i * 37.6 + time * 0.14, size.y))
			draw_rect(Rect2(pos, Vector2(4, 7)), [GOLD, MINT, PINK][i % 3])


func _draw() -> void:
	if not is_node_ready() or world.camp.is_empty():
		return
	var camp: Dictionary = world.camp
	if expanded:
		_journal(camp)
		return
	_weather(camp)
	var width := minf(162, (size.x - 40) / 3)
	var left := Vector2(10, 9)
	_bar(Rect2(left, Vector2(width, 21)), world.hp / 100.0, "%d HP" % world.hp,
			Color("b63e33") if world.hp <= 30 else Color("28765c"))
	_bar(Rect2(left + Vector2(0, 23), Vector2(width, 20)), world.hunger / 100.0, "Food %d" % world.hunger,
			Color("b63e33") if world.hunger <= 25 else Color("a26b2b"))
	var fire_x := size.x / 2 - width * 0.5
	draw_rect(Rect2(fire_x, 9, width, 43), INK)
	draw_rect(Rect2(size.x - 10 - width, 9, width, 43), INK)
	var fuel := "%d:%02d" % [floori(camp.fuel / 60.0), int(camp.fuel) % 60] if camp.fuel else "Out"
	_bar(Rect2(fire_x, 9, width, 21), float(camp.fuel) / camp.capacity, "Fire %d · %s" % [world.fire_tier, fuel],
			Color("a63c30") if camp.fuel <= 60 else Color("d16125"))
	var next := "%d/%d logs" % [camp.logs, camp.nextTier] if camp.nextTier else "Max tier"
	_text(next, Vector2(size.x / 2, 41), width, 14, GOLD)
	var timer := Vector2(size.x - 10 - width / 2, 19)
	_text(heading, timer, width, 17)
	_text(countdown, timer + Vector2(0, 22), width, 15)
	_map(world.controls.map_center, 42, false)
	var line := minf(294, size.x - 120)
	var middle := Vector2(maxf(110 + line / 2, size.x / 2), 70)
	draw_rect(Rect2(middle - Vector2(line / 2, 13), Vector2(line, 48)), Color("10232bcc"))
	var hint := _hint(camp)
	if Time.get_ticks_msec() < celebrate_until:
		hint = celebration
	_text(hint, middle, line - 8, 16, GOLD if night else CREAM)
	if not status.is_empty():
		_text(status, middle + Vector2(0, 22), line - 8, 15, MINT)
	else:
		var event: String = EVENTS[camp.event]
		var meal_label := "1 meal" if camp.meals == 1 else "%d meals" % camp.meals
		var supplies := "1 bandage" if camp.bandages == 1 else "%d bandages" % camp.bandages
		_text("%s · %s · %s" % [event, meal_label, supplies], middle + Vector2(0, 22), line - 8, 13, MINT)
	if ground.length() > 6 or (not camp.fuel and ground.length() > 3):
		_arrow(middle + Vector2(-100, 54), Vector2.ZERO, GOLD, "Fire")
	var nearest := INF
	var fallen := {}
	for item in world.items_in_world:
		if item.kind == "body":
			var dist := ground.distance_to(Vector2(item.x, item.z))
			if dist < nearest:
				fallen = item
				nearest = dist
	if not fallen.is_empty():
		_arrow(middle + Vector2(15, 54), Vector2(fallen.x, fallen.z), ALERT, "P%d!" % fallen.playerId)


func _point(item: Dictionary, center: Vector2, scale_factor: float) -> Vector2:
	return center + Vector2(item.x, item.z).rotated(yaw) * scale_factor


# Keep text separate when several people arrive at the fire together.
func _tag(value: String, pos: Vector2, occupied: Array[Rect2], tint := CREAM) -> void:
	var width := ThemeDB.fallback_font.get_string_size(value, HORIZONTAL_ALIGNMENT_LEFT, -1, 12).x + 4
	for offset in [Vector2.UP * 14, Vector2.DOWN * 14, Vector2.RIGHT * (width / 2 + 6), Vector2.LEFT * (width / 2 + 6)]:
		var center: Vector2 = pos + offset
		var rect := Rect2(center - Vector2(width / 2, 8), Vector2(width, 16))
		if rect.position.x < 0 or rect.end.x > size.x or rect.position.y < 0:
			continue
		if not occupied.any(func(other): return rect.intersects(other)):
			_text(value, center, width, 12, tint)
			occupied.append(rect)
			break


func _map(center: Vector2, radius: float, large: bool) -> void:
	draw_circle(center, radius, INK, true, -1, true)
	draw_arc(center, radius, 0, TAU, 72, Color("b6e6d5"), 2, true)
	var scale_factor: float = (radius - 5) / world.reveal_radius
	if world.safe_ring.visible:
		draw_circle(center, world.safe_radius * scale_factor, Color("ffb4562c"))
	if large:
		for tree in world.trees:
			if not tree.has("regrow"):
				draw_circle(_point(tree, center, scale_factor), clampf(scale_factor, 1.5, 3.5), Color("356459"))
	if world.shop.mapped:
		for pond in world.ponds:
			var water := Color(preload("res://fishing.gd").WATER[int(pond.tier) - 1])
			draw_circle(_point(pond, center, scale_factor), maxf(2, pond.radius * scale_factor), water)
		for item in world.items_in_world:
			if item.kind == "body":
				continue
			var tint := GOLD if item.kind == "wood" else Color("bbcdeb")
			if item.kind == "clay":
				tint = Color("ff9964")
			draw_circle(_point(item, center, scale_factor), 2.4 if large else 1.4, tint)
	var occupied: Array[Rect2] = []
	var north := center + Vector2.UP.rotated(yaw) * radius
	occupied.append(Rect2(north - Vector2(10, 8), Vector2(20, 16)))
	if large:
		for site in world.sites:
			var marker := _point(site, center, scale_factor)
			occupied.append(Rect2(marker - Vector2(5, 5), Vector2(10, 10)))
	for site in world.sites:
		if site.get("saved", false) or site.has("carrier") or site.get("open", false):
			continue
		var pos := _point(site, center, scale_factor)
		if site.kind == "rabbit":
			draw_colored_polygon(PackedVector2Array([pos + Vector2.UP * 6, pos + Vector2.RIGHT * 5,
					pos + Vector2.DOWN * 6, pos + Vector2.LEFT * 5]), PINK)
		elif site.kind != "cache" or world.shop.mapped:
			var extent := Vector2.ONE * (5 if large else 3)
			draw_rect(Rect2(pos - extent, 2 * extent), GOLD if site.kind != "cache" else MINT)
		else:
			continue
		if large:
			_tag(site.get("name", site.kind.capitalize()), pos, occupied)
	for structure in world.camp.structures:
		draw_circle(_point(structure, center, scale_factor), 2, Color("bf8c5e"))
	draw_circle(center, 4.2, Color("ff702e"))
	var me := center + ground.rotated(yaw) * scale_factor
	occupied.append(Rect2(me - Vector2(6, 6), Vector2(12, 12)))
	for id in world.poses:
		var pos := _point(world.poses[id], center, scale_factor)
		if pos.distance_to(me) < 9:
			var direction := (pos - me).normalized()
			if direction.is_zero_approx():
				direction = Vector2.UP.rotated(id * 2.4)
			pos = me + direction * 9
		draw_circle(pos, 4.5, Color("07151c"))
		draw_circle(pos, 3.5, world.player_color(id))
		if large:
			_tag("P%d" % id, pos, occupied, world.player_color(id).lightened(0.35))
	draw_circle(me, 5.0, Color.WHITE)
	draw_circle(me, 3.5, world.player_color(world.local_id))
	for item in world.items_in_world:
		if item.kind == "body":
			var pos := _point(item, center, scale_factor)
			draw_line(pos - Vector2(5, 0), pos + Vector2(5, 0), ALERT, 3)
			draw_line(pos - Vector2(0, 5), pos + Vector2(0, 5), ALERT, 3)
	for id in world.destinations:
		if id < -1:
			var wolf: Vector3 = world.destinations[id]
			var pos := center + Vector2(wolf.x, wolf.z).rotated(yaw) * scale_factor
			draw_circle(pos, 3.5, Color("ff4559"))
	_text("N", north, 20, 12)
	if not large:
		draw_rect(Rect2(center + Vector2(-20, radius + 4), Vector2(40, 20)), INK)
		_text("Map", center + Vector2(0, radius + 13), 40, 13)


func _journal(camp: Dictionary) -> void:
	draw_rect(Rect2(Vector2.ZERO, size), Color("07151cf5"))
	var wide := size.x > size.y * 1.22
	var radius := minf(185, minf(size.x * 0.22, size.y * 0.36)) if wide else minf(162, minf(size.x * 0.36, (size.y - 244) / 2))
	var top := maxf(20, (size.y - radius * 2 - 308) / 2)
	var map_center := Vector2(size.x * 0.26, size.y / 2) if wide else Vector2(size.x / 2, radius + top)
	_map(map_center, radius, true)
	var x := size.x * 0.74 if wide else size.x / 2
	var width := size.x * 0.47 if wide else size.x - 22
	var y := size.y / 2 - 118 if wide else radius * 2 + top + 22
	var gap := minf(28, (size.y - y - 32) / 8)
	var progress := "%d / 3 nights" % camp.nights if camp.short else "%d / 99 days" % camp.days
	_text("Player %d  ·  %s" % [world.local_id, progress], Vector2(x, y), width, 21, world.player_color(world.local_id).lightened(0.3))
	var bonus := "+1 day" if camp.gain == 1 else "+%d days" % camp.gain
	var rows := [
		"Fire %d · %dm open · %s at dawn" % [world.fire_tier, world.reveal_radius, bonus],
		"Chests opened  %d    Fish cooked  %d" % [camp.chests, camp.cooked],
		"%d/4 rabbits safe · Bring them to firelight" % camp.rescued,
		"Pink diamond   Rabbit     Gold square   Chest",
		"White ring   You     Red cross   Help needed",
		"Meals  %d   ·   Bandages  %d   ·   %s" % [camp.meals, camp.bandages, EVENTS[camp.event]],
		"Build a map to reveal supplies and ponds" if not world.shop.mapped else "Green square  Cache    Blue water  Pond",
		"Gear · " + ", ".join(camp.gear) if not camp.gear.is_empty() else "Look for rare gear in cabins and towers",
	]
	for i in rows.size():
		_text(rows[i], Vector2(x, y + (i + 1) * gap), width, 15, MINT if i in [2, 5] else CREAM)
	_text("Tap anywhere to return", Vector2(size.x / 2, size.y - 15), size.x - 12, 14, GOLD)
