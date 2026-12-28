extends Control

const Clearing := preload("res://clearing.gd")
const DAY_MS := 180000
const NIGHT_MS := 90000
const CYCLE_MS := DAY_MS + NIGHT_MS
const WARNING_MS := 20000

var start_ticks := 0
var next_update := 0
var next_position := 0
var is_night := false
var daylight := 0.0
var countdown := ""
var socket := WebSocketPeer.new()
var endpoint: String
var retry_at := -1
var resume_token := "new"
var connection_deadline := 0
var offline: Array = []
var notice := ""
var notice_until := 0
var phase := "title"
var heading := "99 Days"
var detail := ""
var action := Button.new()
var quit_button: Button
var mode_button: Button
var short_run := true
var recap := ""
var health := 100
var roster := ScrollContainer.new()
var names := Label.new()
var clearing: Clearing


func _ready() -> void:
	set_process(false)
	resized.connect(_layout)
	add_child(action)
	action.text = "Join"
	action.custom_minimum_size = Vector2(192, 54)
	action.add_theme_font_size_override("font_size", 22)
	for state in ["normal", "hover", "pressed"]:
		var style := StyleBoxFlat.new()
		style.bg_color = Color({"normal": "ffb456", "hover": "ffcb79", "pressed": "ed9440"}[state])
		style.set_corner_radius_all(12)
		style.shadow_size = 3
		style.shadow_offset = Vector2(0, 3)
		style.shadow_color = Color("07151c")
		action.add_theme_stylebox_override(state, style)
		action.add_theme_color_override("font_" + state + "_color", Color("15262b"))
	action.add_theme_color_override("font_color", Color("15262b"))
	mode_button = action.duplicate()
	add_child(mode_button)
	mode_button.hide()
	mode_button.text = "‹  3 nights · 13½ min  ›"
	mode_button.add_theme_font_size_override("font_size", 15)
	for state in ["normal", "hover", "pressed"]:
		var style := StyleBoxFlat.new()
		style.bg_color = Color("23505a") if state != "pressed" else Color("357170")
		style.set_corner_radius_all(12)
		mode_button.add_theme_stylebox_override(state, style)
		mode_button.add_theme_color_override("font_" + state + "_color", Color("fff1d6"))
	mode_button.add_theme_color_override("font_color", Color("fff1d6"))
	mode_button.pressed.connect(func():
		short_run = not short_run
		mode_button.text = "‹  3 nights · 13½ min  ›" if short_run else "‹  99 days · Long run  ›"
	)
	quit_button = action.duplicate()
	add_child(quit_button)
	quit_button.text = "Quit"
	quit_button.hide()
	quit_button.pressed.connect(_quit_run)
	action.pressed.connect(_on_action)

	add_child(roster)
	roster.hide()
	roster.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	roster.add_child(names)
	names.size_flags_horizontal = Control.SIZE_EXPAND_FILL
	names.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
	names.add_theme_font_size_override("font_size", 18)
	names.add_theme_color_override("font_color", Color("fff1d6"))
	names.add_theme_constant_override("line_spacing", 6)
	_layout()


func _layout() -> void:
	action.position = size / 2 + Vector2(-96, 22 if phase in ["lost", "won"] else 54)
	if phase == "lobby":
		action.position.y += 50
	mode_button.position = size / 2 + Vector2(-96, 40)
	quit_button.position = size / 2 + Vector2(-96, 90)
	roster.position = size / 2 + Vector2(-146, -60)
	roster.size = Vector2(292, 100)
	queue_redraw()


func _quit_run() -> void:
	set_process(false)
	socket.close()
	socket = WebSocketPeer.new()
	resume_token = "new"
	phase = "title"
	heading = "99 Days"
	detail = ""
	action.text = "Join"
	quit_button.hide()
	_layout()


func _on_action() -> void:
	if phase in ["lost", "won"]:
		socket.send_text("restart")
		return
	if phase == "lobby":
		socket.send_text("start_short" if short_run else "start")
		return
	if not OS.has_feature("web"):
		detail = "Run make play and join in a browser"
		queue_redraw()
		return
	var location = JavaScriptBridge.get_interface("location")
	endpoint = "wss://" + location.host + "/session"
	action.hide()
	detail = "Joining…"
	queue_redraw()
	_connect_session()
	set_process(true)


func _connect_session() -> void:
	retry_at = -1
	connection_deadline = Time.get_ticks_msec() + 15000
	socket = WebSocketPeer.new()
	socket.inbound_buffer_size = 2 * 1024 * 1024
	socket.connect_to_url(endpoint + "?resume=" + resume_token)


func _disconnected() -> void:
	action.hide()
	roster.hide()
	mode_button.hide()
	quit_button.hide()
	if clearing:
		clearing.queue_free()
		clearing = null
	phase = "title"
	heading = "99 Days"
	detail = "Disconnected · Retrying…"
	queue_redraw()
	retry_at = Time.get_ticks_msec() + 2000


func _process(_delta: float) -> void:
	var now := Time.get_ticks_msec()
	if retry_at >= 0:
		if now >= retry_at:
			_connect_session()
		return
	socket.poll()
	if socket.get_ready_state() == WebSocketPeer.STATE_OPEN:
		while socket.get_available_packet_count() > 0:
			var data = JSON.parse_string(socket.get_packet().get_string_from_utf8())
			if data is Dictionary:
				connection_deadline = now + 15000
				if data.get("type") == "session":
					_show_session(data)
				elif data.get("type") in ["arrow", "impact", "hit"] and clearing:
					clearing.combat_event(data)
				elif data.get("type") == "fishing" and clearing:
					clearing.fishing.sync(data)
					clearing.controls.fishing_state = data.state
					clearing.controls.queue_redraw()
					if data.has("note"):
						notice = data.note
						notice_until = now + 2200
						next_update = 0
						queue_redraw()
				elif data.get("type") == "vitals" and clearing:
					health = int(data.health)
					clearing.set_vitals(data)
				elif data.get("type") == "pose" and clearing:
					clearing.pose_update(data)
				elif data.get("type") == "note" and clearing:
					notice = data.text
					notice_until = now + 3000
					if data.get("placed", false):
						clearing.outposts.cancel_build()
					next_update = 0
				elif data.get("type") == "wildlife" and clearing:
					clearing.sync_animals(data.animals)
					clearing.hud.queue_redraw()
					queue_redraw()
				if data.has("elapsedMs"):
					start_ticks = Time.get_ticks_msec() - int(data.elapsedMs)
					next_update = 0
	# A dropped Wi-Fi link can leave a browser socket open without receiving clocks.
	if socket.get_ready_state() == WebSocketPeer.STATE_CLOSED or now >= connection_deadline:
		socket.close()
		_disconnected()
		return
	if phase == "game" and clearing:
		var ticks := Time.get_ticks_msec()
		if health > 0 and ticks >= next_position:
			next_position = ticks + 100
			var pos := clearing.player.position
			_send_position("position", Vector2(pos.x, pos.z))
		if ticks >= next_update:
			next_update = ticks + _update_cycle(ticks - start_ticks)


# Return the delay until the next countdown tick or fade frame.
func _update_cycle(elapsed_ms: int) -> int:
	var cycle_time := elapsed_ms % CYCLE_MS
	var day := cycle_time < DAY_MS
	is_night = not day
	var remaining := (DAY_MS if day else CYCLE_MS) - cycle_time
	var number := 1 + floori(float(elapsed_ms) / CYCLE_MS)
	if clearing and not clearing.camp.is_empty() and not clearing.camp.short:
		number = int(clearing.camp.days) + 1
	heading = ("Day %d" if day else "Night %d") % number
	var seconds := ceili(remaining / 1000.0)
	var event := "Nightfall" if day else "Sunrise"
	countdown = "%s in %d:%02d" % [event, floori(seconds / 60.0), seconds % 60]
	var fade := smoothstep(0.0, WARNING_MS, WARNING_MS - remaining)
	daylight = 1.0 - fade if day else fade
	if clearing:
		clearing.set_light(daylight)
		clearing.hud.update_clock(heading, countdown, is_night, _connection_status())
	queue_redraw()
	var until_tick := (remaining - 1) % 1000 + 1
	return mini(50, until_tick) if remaining <= WARNING_MS else until_tick


func _report_safety(ground: Vector2) -> void:
	_send_position("position", ground)
	queue_redraw()


func _send_position(kind: String, ground: Vector2) -> void:
	if socket.get_ready_state() == WebSocketPeer.STATE_OPEN:
		if kind != "position":
			_send_position("position", ground)
		var packet := {"type": kind, "x": ground.x, "z": ground.y}
		if kind == "position":
			packet.y = clearing.player.position.y
			packet.yaw = clearing.yaw
		socket.send_text(JSON.stringify(packet))


func _swing(tool: String) -> void:
	if tool in ["bow", "spear", "axe"] and socket.get_ready_state() == WebSocketPeer.STATE_OPEN:
		var pos := clearing.player.position
		_send_position("position", Vector2(pos.x, pos.z))
		socket.send_text(JSON.stringify({
			"type": "attack", "weapon": tool, "x": pos.x, "z": pos.z,
			"yaw": clearing.yaw, "range": clearing.aim_range()
		}))
	elif tool in ["shovel", "pickaxe"]:
		var pos: Vector3 = clearing.player.position
		_send_position("dig" if tool == "shovel" else "mine", Vector2(pos.x, pos.z))


func _drop_item(kind: String) -> void:
	if socket.get_ready_state() != WebSocketPeer.STATE_OPEN:
		return
	var pos: Vector3 = clearing.player.position
	_send_position("position", Vector2(pos.x, pos.z))
	var ground := Vector2(pos.x, pos.z) + Vector2.UP.rotated(-clearing.yaw)
	ground = ground.limit_length(clearing.reveal_radius - clearing.PLAYER_RADIUS)
	socket.send_text(JSON.stringify({"type": "drop", "kind": kind, "x": ground.x, "z": ground.y}))


func _interact(kind: String, extra: Dictionary) -> void:
	if socket.get_ready_state() != WebSocketPeer.STATE_OPEN:
		return
	var pos := clearing.player.position
	_send_position("position", Vector2(pos.x, pos.z))
	socket.send_text(JSON.stringify({"type": kind, "x": pos.x, "z": pos.z}.merged(extra)))


func _fish(kind: String, target: Vector3) -> void:
	_interact(kind, {"targetX": target.x, "targetZ": target.z})


func _craft(id: String) -> void:
	_interact("craft", {"id": id})


func _show_session(data: Dictionary) -> void:
	var returning: bool = phase == "title" and resume_token != "new" and data.get("token") == resume_token
	resume_token = data.get("token", "new")
	var previous := offline
	offline = data.get("offline", [])
	if phase != "game":
		notice = ""
	if returning and data.phase == "game":
		notice = "Back at the fire"
		notice_until = Time.get_ticks_msec() + 4000
	elif data.phase == "game":
		for id in previous:
			if id in data.players:
				notice = "Player %d returned to the fire" % id
				notice_until = Time.get_ticks_msec() + 4000
				break
	phase = data.phase
	roster.visible = phase == "lobby"
	quit_button.visible = phase in ["lost", "won"]
	mode_button.visible = roster.visible and data.id == data.leader
	action.visible = quit_button.visible or (roster.visible and data.id == data.leader)
	health = 0 if quit_button.visible else int(data.get("health", 100))
	var watching := health == 0 and data.has("carrier")
	var show_world := phase == "game" and (health > 0 or watching)
	if clearing and (not show_world or watching != (clearing.carrier_id != 0)):
		clearing.queue_free()
		clearing = null
	if quit_button.visible:
		heading = "Sunrise!" if phase == "won" else "Game over"
		var days := int(data.daysSurvived)
		detail = "You survived 1 day" if days == 1 else "You survived %d days" % days
		recap = ""
		if data.has("camp"):
			var camp: Dictionary = data.camp
			recap = "Rabbits saved  %d   ·   Chests  %d   ·   Fish cooked  %d" % [camp.rescued, camp.chests, camp.cooked]
			if camp.short:
				detail = "%d of 3 nights · %s" % [camp.nights, "1 day earned" if days == 1 else "%d days earned" % days]
			elif phase == "won":
				detail = "99 days together in %d nights!" % camp.nights
		action.text = "Restart"
	elif phase == "game" and health == 0 and not watching:
		heading = "Need help"
		match data.get("rescue", "waiting"):
			"carried": detail = "Waiting for your carrier to reconnect"
			_: detail = "A friend can bandage or carry you"
	elif phase == "lobby":
		heading = "Lobby"
		action.text = "Start"
		detail = "" if action.visible else "Waiting for the leader to start…"
		var rows := PackedStringArray()
		for id in data.players:
			var row := "Player %d" % id
			if id == data.id:
				row += " (you)"
			if id == data.leader:
				row += "  ·  Leader"
			rows.append(row)
		names.text = "\n".join(rows)
	else:
		var spawning := clearing == null
		if spawning:
			clearing = Clearing.new()
			clearing.local_id = int(data.carrier.id if watching else data.get("id", 1))
			clearing.trees = data.get("trees", [])
			clearing.ponds = data.get("ponds", [])
			add_child(clearing)
			clearing.fishing.request.connect(_fish)
			clearing.interact.connect(_interact)
			clearing.pickup_requested.connect(func(pos): _send_position("pickup", pos))
			clearing.carry_requested.connect(func(pos): _send_position("carry", pos))
			clearing.collect_requested.connect(func(pos): _send_position("collect", pos))
			clearing.safety_changed.connect(_report_safety)
			clearing.controls.swing.connect(_swing)
			clearing.controls.drop_requested.connect(_drop_item)
			clearing.shop.craft.connect(_craft)
		if watching:
			clearing.follow_carrier(data.carrier)
		clearing.sync_team(data.get("team", []), spawning)
		clearing.sync_land(data)
		clearing.sync_deposits(data.get("mounds", []), data.get("boulders", []))
		if data.has("workbench"):
			clearing.sync_workbench(data)
		if data.has("items"):
			clearing.sync_items(data.items, data.pickupRadius, data.get("elapsedMs", 0))
			if not watching:
				clearing.controls.next_fish = data.get("nextFish", "")
				clearing.controls.set_inventory(data.inventory, data.get("workbench", {}).get("built", []))
		next_update = 0
		var count := int(data.get("living", data.players.size()))
		detail = "1 survivor online" if count == 1 else "%d survivors online" % count
	_layout()


func _connection_status() -> String:
	if offline.size() == 1:
		return "Player %d offline" % offline[0]
	if offline.size() > 1:
		return "%d players offline" % offline.size()
	return notice if Time.get_ticks_msec() < notice_until else ""


func _draw() -> void:
	if phase == "game" and clearing and clearing.carrier_id:
		draw_set_transform(Vector2(size.x / 2, 0))
		_center_text("Player %d is carrying you" % clearing.carrier_id, 32, 20, Color("fff1d6"))
		_center_text(countdown, 56, 16, Color.WHITE)
		return
	if phase == "game" and health > 0:
		return
	var sky := Color("214053") if phase == "won" else Color("10232b")
	draw_rect(Rect2(Vector2.ZERO, size), sky)
	draw_set_transform(size / 2)
	var rng := RandomNumberGenerator.new()
	rng.seed = 99
	if phase == "won":
		for i in 80:
			var color := sky.lerp(Color("fa935d"), i / 80.0)
			draw_rect(Rect2(-size.x / 2, -size.y / 2 + i * size.y / 80, size.x, size.y / 80 + 1), color)
		var dawn := Vector2(127, -114)
		for r in [64, 48, 34]:
			draw_circle(dawn, r, Color("ffda7733"))
		draw_circle(dawn, 26, Color("ffebac"))
	for i in range(100):
		var star := Vector2(rng.randf_range(-size.x / 2, size.x / 2), rng.randf_range(-size.y / 2, -45))
		draw_circle(star, rng.randf_range(0.4, 1.3), Color("a0c7bd"))
	var orb := Vector2(123, -143)
	if phase != "won":
		draw_circle(orb, 18, Color("ffe2a6"))
		draw_circle(orb - Vector2(7, 6), 17, sky)
	for layer in range(2):
		var color := Color("193d40") if layer == 0 else Color("0a1a21")
		var ground := 100 + layer * 35
		draw_rect(Rect2(-size.x / 2, ground, size.x, size.y / 2 - ground), color)
		for x in range(-int(size.x / 2) - 40, int(size.x / 2) + 40, 32):
			var height := rng.randf_range(80, 185) + layer * 35
			height *= clampf((absf(x) - 90) / 85, 0.1, 1)
			for tier in range(3):
				var base := ground - tier * height * 0.23
				var width := 37 - tier * 6
				draw_colored_polygon(PackedVector2Array([
					Vector2(x - width, base), Vector2(x, base - height * 0.54),
					Vector2(x + width, base)
				]), color)

	if phase in ["won", "lost", "game"]:
		if phase == "won":
			draw_rect(Rect2(-190, -52, 380, 58), Color("10232be8"))
		_center_text(heading, -68, 46, Color("fff1d6"))
		_center_text(detail, -32, 19, Color("b6e6d5"))
		if phase != "game":
			_center_text(recap, -8, 15, Color("ffcb79"))
		if phase == "game" and not offline.is_empty():
			_center_text(_connection_status(), 20, 17, Color("ffb456"))
		return
	if phase == "lobby":
		_center_text(heading, -87, 42, Color("fff1d6"))
	else:
		draw_colored_polygon(PackedVector2Array([
			Vector2(-23, -64), Vector2(-14, -99), Vector2(-7, -88),
			Vector2(3, -124), Vector2(23, -64)
		]), Color("ff8040"))
		draw_colored_polygon(PackedVector2Array([
			Vector2(-11, -64), Vector2(4, -92), Vector2(12, -64)
		]), Color("ffda91"))
		draw_line(Vector2(-26, -58), Vector2(26, -58), Color("ffda91"), 5)
		_center_text(heading, 17, 60, Color("fff1d6"))
	_center_text(detail, 86, 18, Color("b6e6d5"))


func _center_text(value: String, y: int, height: int, color: Color) -> void:
	if phase in ["game", "won"]:
		draw_string_outline(ThemeDB.fallback_font, Vector2(-200, y), value,
				HORIZONTAL_ALIGNMENT_CENTER, 400, height, 5, Color("10232bbf"))
	draw_string(ThemeDB.fallback_font, Vector2(-200, y), value,
			HORIZONTAL_ALIGNMENT_CENTER, 400, height, color)
