extends Control

signal orbit(delta: Vector2)
signal zoom(factor: float)
signal jump
signal fish
signal put_away
signal swing(tool: String)
signal drop_requested(kind: String)

const STICK_RADIUS := 54.0
const JUMP_RADIUS := 39.0
const ACTION_RADIUS := 34.0
const TOOLS := ["axe", "pickaxe", "shovel", "fishing_pole", "spear", "bow"]
const HOLD_MS := 3000
const SLOT_COUNT := 8
const COMPACT_WIDTH := 640
const MOUSE := -2

var stick_center := Vector2(84, 316)
var jump_center := Vector2(331, 316)
var action_center := Vector2.ZERO
var nearby_center := Vector2.ZERO
var nearby_label := ""
var nearby_action := Callable()
var slot_count := SLOT_COUNT
var slot_spacing := 0.0
var next_fish := ""
var fishing_state := "idle"
var arrows := 0
var selected := ""
var swing_id := -1
var drop_id := -1
var hold_started := 0
var movement := Vector2.ZERO
var stick_id := -1
var jump_id := -1
var camera_fingers := {}
var slots: Array[String] = []
var inventory := {"wood": 0, "stone": 0}
var pickup_text := ""
var pickup_timer := Timer.new()


func _ready() -> void:
	add_child(pickup_timer)
	pickup_timer.one_shot = true
	pickup_timer.wait_time = 1.25
	pickup_timer.timeout.connect(queue_redraw)
	mouse_filter = MOUSE_FILTER_IGNORE
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	resized.connect(_layout)
	get_window().focus_exited.connect(_reset)
	_layout()


func _layout() -> void:
	var control_y := size.y - (140 if size.x < COMPACT_WIDTH else 84)
	stick_center = Vector2(84, control_y)
	jump_center = Vector2(size.x - 69, control_y)
	action_center = jump_center + Vector2(0, -94)
	nearby_center = action_center + Vector2.LEFT * 86
	_size_slots()
	_reset()


func _size_slots() -> void:
	slot_count = maxi(SLOT_COUNT, slots.size())
	var margin := 12 if size.x < COMPACT_WIDTH else 150
	slot_spacing = minf(62, (size.x - 2 * margin) / slot_count)


func _slot_center(index: int) -> Vector2:
	var offset := (index - (slot_count - 1) / 2.0) * slot_spacing
	return Vector2(size.x / 2 + offset, size.y - 42)


func _cancel_drop() -> void:
	drop_id = -1
	set_process(false)
	queue_redraw()


func _process(_delta: float) -> void:
	if Time.get_ticks_msec() - hold_started >= HOLD_MS:
		_cancel_drop()
		drop_requested.emit(selected)
	else:
		queue_redraw()


func _reset() -> void:
	stick_id = -1
	jump_id = -1
	swing_id = -1
	movement = Vector2.ZERO
	camera_fingers.clear()
	_cancel_drop()


func set_nearby_action(label := "", action := Callable()) -> void:
	if nearby_label != label or nearby_action != action:
		nearby_label = label
		nearby_action = action
		queue_redraw()


func set_shopping(active: bool) -> void:
	_reset()
	set_process_input(not active)
	visible = not active


func _input(event: InputEvent) -> void:
	if event is InputEventScreenTouch:
		_touch(event.index, event.position, event.pressed and not event.canceled)
	elif event is InputEventScreenDrag:
		_drag(event.index, event.position)
	elif event.device == InputEvent.DEVICE_ID_EMULATION:
		return
	elif event is InputEventMouseButton:
		if event.button_index == MOUSE_BUTTON_LEFT:
			_touch(MOUSE, event.position, event.pressed)
		elif event.pressed and event.button_index == MOUSE_BUTTON_WHEEL_UP:
			zoom.emit(0.9)
		elif event.pressed and event.button_index == MOUSE_BUTTON_WHEEL_DOWN:
			zoom.emit(1.1)
	elif event is InputEventMouseMotion:
		_drag(MOUSE, event.position)
	elif event is InputEventKey and event.pressed and not event.echo and event.keycode == KEY_SPACE:
		jump.emit()


# Each contact keeps its role until release, even across the other controls.
func _touch(id: int, pos: Vector2, pressed: bool) -> void:
	if not pressed:
		if id == stick_id:
			stick_id = -1
			movement = Vector2.ZERO
		if id == jump_id:
			jump_id = -1
		if id == swing_id:
			swing_id = -1
		if id == drop_id:
			_cancel_drop()
		camera_fingers.erase(id)
	elif nearby_action.is_valid() and pos.distance_to(nearby_center) <= ACTION_RADIUS + 6:
		get_viewport().set_input_as_handled()
		nearby_action.call()
	elif selected != "" and pos.distance_to(action_center) <= ACTION_RADIUS + 6:
		if selected in TOOLS:
			if swing_id == -1:
				swing_id = id
				if selected == "fishing_pole":
					fish.emit()
				elif selected != "bow" or arrows > 0:
					swing.emit(selected)
		elif drop_id == -1:
			drop_id = id
			hold_started = Time.get_ticks_msec()
			set_process(true)
	elif pos.distance_to(stick_center) <= STICK_RADIUS + 12:
		if stick_id == -1:
			stick_id = id
			_drag(id, pos)
	elif pos.distance_to(jump_center) <= JUMP_RADIUS + 10:
		if jump_id == -1:
			jump_id = id
			jump.emit()
	else:
		var hit := Vector2.ONE * slot_spacing
		for i in slot_count:
			if Rect2(_slot_center(i) - hit / 2, hit).has_point(pos):
				_cancel_drop()
				swing_id = -1
				var previous := selected
				selected = slots[i] if i < slots.size() else ""
				if previous == "fishing_pole" and selected != previous:
					put_away.emit()
				queue_redraw()
				return
		if camera_fingers.size() < 2:
			camera_fingers[id] = pos
	queue_redraw()


func _drag(id: int, pos: Vector2) -> void:
	if id == stick_id:
		var offset := (pos - stick_center) / STICK_RADIUS
		movement = offset.limit_length() if offset.length() > 0.1 else Vector2.ZERO
		queue_redraw()
	elif id == drop_id:
		if pos.distance_to(action_center) > ACTION_RADIUS + 6:
			_cancel_drop()
	elif camera_fingers.has(id):
		var previous: Vector2 = camera_fingers[id]
		camera_fingers[id] = pos
		if camera_fingers.size() == 1:
			orbit.emit(pos - previous)
		else:
			for other in camera_fingers:
				if other != id:
					var anchor: Vector2 = camera_fingers[other]
					zoom.emit(maxf(16, previous.distance_to(anchor)) / maxf(16, pos.distance_to(anchor)))


func _draw() -> void:
	if selected == "bow":
		draw_circle(size / 2, 5, Color("10232b"), true, -1, true)
		draw_circle(size / 2, 3, Color.WHITE if arrows else Color("ff795c"), true, -1, true)
	var ink := Color("10232b99")
	var rim := Color("fff1d699")
	draw_circle(stick_center, STICK_RADIUS, ink, true, -1, true)
	draw_circle(stick_center, STICK_RADIUS, rim, false, 2, true)
	draw_circle(stick_center + movement * 34, 21, Color("fff1d6dc"), true, -1, true)
	draw_circle(jump_center, JUMP_RADIUS, Color("ffb456") if jump_id != -1 else ink, true, -1, true)
	draw_circle(jump_center, JUMP_RADIUS, rim, false, 2, true)
	draw_set_transform(jump_center)
	var arrow := ink if jump_id != -1 else Color("fff1d6")
	draw_polyline(PackedVector2Array([Vector2(-14, -2), Vector2(0, -16), Vector2(14, -2)]), arrow, 5, true)
	draw_line(Vector2(0, -14), Vector2(0, 11), arrow, 5, true)
	draw_line(Vector2(-14, 18), Vector2(14, 18), arrow, 3, true)
	if nearby_action.is_valid():
		_draw_action_button(nearby_center, nearby_label, false)
	if selected != "":
		_draw_action()
	_draw_inventory()


func _draw_action_button(center: Vector2, label: String, pressed: bool) -> void:
	draw_set_transform(center)
	var cream := Color("fff1d6")
	draw_circle(Vector2.ZERO, ACTION_RADIUS, Color("ffb456") if pressed else Color("10232bdb"), true, -1, true)
	draw_circle(Vector2.ZERO, ACTION_RADIUS, cream, false, 2, true)
	if label != "":
		draw_string(ThemeDB.fallback_font, Vector2(-34, 6), label, HORIZONTAL_ALIGNMENT_CENTER, 68, 16,
				Color("10232b") if pressed else cream)


func _draw_action() -> void:
	if selected in TOOLS:
		var label := "Swing"
		if selected == "fishing_pole":
			label = "Cast" if fishing_state == "idle" else "Hook"
		elif selected == "spear":
			label = "Thrust"
		elif selected == "bow":
			label = "Shoot" if arrows else "Empty"
			draw_set_transform(action_center)
			var ammo := "%d arrows" % arrows
			draw_string_outline(ThemeDB.fallback_font, Vector2(-60, -43), ammo, HORIZONTAL_ALIGNMENT_CENTER, 120, 15, 4, Color("10232b"))
			draw_string(ThemeDB.fallback_font, Vector2(-60, -43), ammo, HORIZONTAL_ALIGNMENT_CENTER, 120, 15)
		var pressed := swing_id != -1 or (selected == "fishing_pole" and fishing_state == "bite")
		_draw_action_button(action_center, label, pressed)
		return
	_draw_action_button(action_center, "", false)
	var cream := Color("fff1d6")
	var font := ThemeDB.fallback_font
	if selected == "fish":
		draw_string(font, Vector2(-55, -42), next_fish, HORIZONTAL_ALIGNMENT_CENTER, 110, 16, cream)
	var remaining := HOLD_MS
	if drop_id != -1:
		remaining = maxi(0, HOLD_MS - (Time.get_ticks_msec() - hold_started))
		var end := -PI / 2 + TAU * (1.0 - float(remaining) / HOLD_MS)
		draw_arc(Vector2.ZERO, ACTION_RADIUS, -PI / 2, end, 64, Color("ffb456"), 5, true)
	draw_string(font, Vector2(-34, -1), "Drop", HORIZONTAL_ALIGNMENT_CENTER, 68, 16, cream)
	var hint := "Hold 3s" if drop_id == -1 else "%.1fs" % (remaining / 1000.0)
	draw_string(font, Vector2(-34, 16), hint, HORIZONTAL_ALIGNMENT_CENTER, 68, 12, Color("ffce78"))


func set_inventory(resources: Dictionary, built: Array = []) -> void:
	var counts := resources.duplicate()
	for kind in built:
		if kind in TOOLS:
			counts[kind] = 1
	var gains := PackedStringArray()
	slots = slots.filter(func(kind): return counts.get(kind, 0) > 0)
	for kind in counts:
		if counts[kind] > 0 and kind not in slots:
			slots.append(kind)
		var gained := int(counts[kind]) - int(inventory.get(kind, 0))
		if gained > 0:
			gains.append("+%d %s" % [gained, kind.capitalize()])
	if selected != "" and selected not in slots:
		selected = ""
		swing_id = -1
		_cancel_drop()
	_size_slots()
	inventory = counts
	if not gains.is_empty():
		pickup_text = "  ".join(gains)
		pickup_timer.start()
	queue_redraw()


func _draw_inventory() -> void:
	var center := Vector2(size.x / 2, size.y - 42)
	var cream := Color("fff1d6")
	var font := ThemeDB.fallback_font
	if not pickup_timer.is_stopped():
		var width := minf(size.x - 24, 360)
		var font_size := 16
		while font_size > 11 and font.get_string_size(pickup_text, HORIZONTAL_ALIGNMENT_LEFT, -1, font_size).x > width:
			font_size -= 1
		draw_set_transform(center)
		draw_string_outline(font, Vector2(-width / 2, -88), pickup_text, HORIZONTAL_ALIGNMENT_CENTER, width, font_size, 5, Color("10232b"))
		draw_string(font, Vector2(-width / 2, -88), pickup_text, HORIZONTAL_ALIGNMENT_CENTER, width, font_size, cream)
	var scale_factor := Vector2.ONE * (slot_spacing / 62)
	for i in slot_count:
		draw_set_transform(_slot_center(i), 0, scale_factor)
		var slot := Rect2(-28, -28, 56, 56)
		var occupied := i < slots.size()
		var active := occupied and slots[i] == selected
		draw_rect(slot, Color("734a25") if active else Color("10232bdb"))
		draw_rect(slot, Color("ffb456") if active else Color("fff1d680"), false, 4 if active else 2)
		if not occupied:
			continue
		var kind := slots[i]
		if kind in TOOLS:
			_draw_tool(kind)
		elif kind == "body":
			draw_line(Vector2(-18, -10), Vector2(-4, -10), Color("ffb348"), 12, true)
			draw_line(Vector2(-14, -16), Vector2(-14, -4), Color("be4930"), 3)
		elif kind == "fish":
			draw_circle(Vector2(-12, -11), 8, Color("76e0df"))
			draw_colored_polygon(PackedVector2Array([Vector2(-7,-11), Vector2(1,-18), Vector2(1,-4)]), cream)
			draw_circle(Vector2(-15, -13), 2, Color("10232b"))
		elif kind == "clay":
			draw_circle(Vector2(-12, -10), 10, Color("bd5031"))
			draw_circle(Vector2(-10, -13), 7, Color("ff9964"))
		elif kind == "wood":
			draw_line(Vector2(-16, -4), Vector2(-3, -15), Color("ba6235"), 12)
			draw_circle(Vector2(-16, -4), 6, Color("ffce78"))
			draw_circle(Vector2(-16, -4), 3, Color("ba6235"))
		else:
			draw_colored_polygon(PackedVector2Array([
				Vector2(-22, -6), Vector2(-17, -17), Vector2(-8, -19),
				Vector2(-1, -9), Vector2(-6, -2), Vector2(-18, -1)
			]), Color("c8d9e9"))
			draw_line(Vector2(-18, -3), Vector2(-6, -5), Color("768ba7"), 4)
		if kind not in TOOLS:
			draw_string(font, Vector2(-22, 4), str(int(inventory[kind])), HORIZONTAL_ALIGNMENT_RIGHT, 44, 18, Color.WHITE)
		draw_string(font, Vector2(-28, 21), "Pole" if kind == "fishing_pole" else kind.capitalize(), HORIZONTAL_ALIGNMENT_CENTER, 56, 13, cream)


func _draw_tool(kind: String) -> void:
	var steel := Color("c8d9e9")
	if kind == "bow":
		draw_arc(Vector2(-12, 5), 25, -PI / 2, 0, 16, Color("dc954c"), 4, true)
		draw_line(Vector2(-12, -20), Vector2(13, 5), steel, 2, true)
		return
	draw_line(Vector2(-11, 6), Vector2(9, -16), Color("dc954c"), 5, true)
	match kind:
		"fishing_pole":
			draw_line(Vector2(9, -16), Vector2(16, 1), steel, 2, true)
			draw_circle(Vector2(16, 1), 5, Color("ff6542"))
			draw_circle(Vector2(-6, 4), 4, steel)
		"spear":
			draw_colored_polygon(PackedVector2Array([
				Vector2(0, -16), Vector2(16, -23), Vector2(10, -7)
			]), steel)
		"axe":
			draw_colored_polygon(PackedVector2Array([
				Vector2(1, -20), Vector2(9, -17), Vector2(19, -9),
				Vector2(10, 0), Vector2(5, -10), Vector2(-3, -15)
			]), steel)
		"pickaxe":
			draw_polyline(PackedVector2Array([
				Vector2(-8, -21), Vector2(5, -17), Vector2(15, -8), Vector2(18, 3)
			]), steel, 5, true)
		"shovel":
			draw_colored_polygon(PackedVector2Array([
				Vector2(-1, -17), Vector2(7, -24), Vector2(17, -24),
				Vector2(17, -14), Vector2(10, -7)
			]), steel)
