extends Control

const DAY_MS := 180000
const NIGHT_MS := 90000
const CYCLE_MS := DAY_MS + NIGHT_MS
const WARNING_MS := 20000

var start_ticks := 0
var next_update := 0
var daylight := 0.0
var countdown := ""
var socket := WebSocketPeer.new()
var endpoint: String
var retry_at := -1
var phase := "title"
var heading := "99 Days"
var detail := ""
var action := Button.new()
var roster := ScrollContainer.new()
var names := Label.new()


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
	action.position = size / 2 + Vector2(-96, 54)
	roster.position = size / 2 + Vector2(-146, -60)
	roster.size = Vector2(292, 100)
	queue_redraw()


func _on_action() -> void:
	if phase == "lobby":
		socket.send_text("start")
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
	socket.connect_to_url(endpoint)
	set_process(true)


func _process(_delta: float) -> void:
	socket.poll()
	match socket.get_ready_state():
		WebSocketPeer.STATE_CLOSED:
			var now := Time.get_ticks_msec()
			if retry_at < 0:
				action.hide()
				roster.hide()
				phase = "title"
				heading = "99 Days"
				detail = "Reconnecting…"
				queue_redraw()
				retry_at = now + 2000
			elif now >= retry_at:
				retry_at = -1
				socket = WebSocketPeer.new()
				socket.connect_to_url(endpoint)
		WebSocketPeer.STATE_OPEN:
			while socket.get_available_packet_count() > 0:
				var data = JSON.parse_string(socket.get_packet().get_string_from_utf8())
				if data is Dictionary:
					if data.get("type") == "session":
						_show_session(data)
					if data.has("elapsedMs"):
						start_ticks = Time.get_ticks_msec() - int(data.elapsedMs)
						next_update = 0
	if phase == "game":
		var ticks := Time.get_ticks_msec()
		if ticks >= next_update:
			next_update = ticks + _update_cycle(ticks - start_ticks)


# Return the delay until the next countdown tick or fade frame.
func _update_cycle(elapsed_ms: int) -> int:
	var cycle_time := elapsed_ms % CYCLE_MS
	var day := cycle_time < DAY_MS
	var remaining := (DAY_MS if day else CYCLE_MS) - cycle_time
	var number := 1 + floori(float(elapsed_ms) / CYCLE_MS)
	heading = ("Day %d" if day else "Night %d") % number
	var seconds := ceili(remaining / 1000.0)
	var event := "Nightfall" if day else "Sunrise"
	countdown = "%s in %d:%02d" % [event, floori(seconds / 60.0), seconds % 60]
	var fade := smoothstep(0.0, WARNING_MS, WARNING_MS - remaining)
	daylight = 1.0 - fade if day else fade
	queue_redraw()
	var until_tick := (remaining - 1) % 1000 + 1
	return mini(50, until_tick) if remaining <= WARNING_MS else until_tick


func _show_session(data: Dictionary) -> void:
	phase = data.phase
	roster.visible = phase == "lobby"
	action.visible = roster.visible and data.id == data.leader
	if phase == "lobby":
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
		var count: int = data.players.size()
		detail = "1 player at camp" if count == 1 else "%d players at camp" % count
	queue_redraw()


func _draw() -> void:
	var light := daylight if phase == "game" else 0.0
	var twilight := 1.0 - absf(2.0 * light - 1.0)
	var sky := Color("10232b").lerp(Color("306e91"), light).lerp(Color("90465a"), twilight)
	var horizon := sky.lerp(Color("ffc17a"), twilight * 0.55).lerp(Color("91dccc"), light * 0.3)
	draw_polygon(PackedVector2Array([
		Vector2.ZERO, Vector2(size.x, 0), size, Vector2(0, size.y)
	]), PackedColorArray([sky, sky, horizon, horizon]))
	draw_set_transform(size / 2)
	var rng := RandomNumberGenerator.new()
	rng.seed = 99
	for i in range(100):
		var star := Vector2(rng.randf_range(-size.x / 2, size.x / 2), rng.randf_range(-size.y / 2, -45))
		draw_circle(star, rng.randf_range(0.4, 1.3), Color(Color("a0c7bd"), 1.0 - light))
	var orb := Vector2(123, -143 + 40 * twilight)
	draw_circle(orb, 18 + 4 * light, Color("ffe2a6").lerp(Color("fff2ac"), light))
	var cutout := orb - Vector2(7, 6) * (1.0 + 3.3 * light)
	if light < 1.0:
		draw_circle(cutout, 17, sky.lerp(horizon, 0.5 + cutout.y / size.y))
	for layer in range(2):
		var color := Color("193d40") if layer == 0 else Color("0a1a21")
		color = color.lerp(Color("418675") if layer == 0 else Color("184942"), light)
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
	if phase == "game":
		_center_text(countdown, 54, 22, Color("ffedb8"))
		_center_text(detail, 86, 18, Color.WHITE)
	else:
		_center_text(detail, 86, 18, Color("b6e6d5"))


func _center_text(value: String, y: int, height: int, color: Color) -> void:
	if phase == "game":
		draw_string_outline(ThemeDB.fallback_font, Vector2(-200, y), value,
				HORIZONTAL_ALIGNMENT_CENTER, 400, height, 5, Color("10232bbf"))
	draw_string(ThemeDB.fallback_font, Vector2(-200, y), value,
			HORIZONTAL_ALIGNMENT_CENTER, 400, height, color)
