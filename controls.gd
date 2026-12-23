extends Control

signal orbit(delta: Vector2)
signal zoom(factor: float)
signal jump

const STICK_RADIUS := 54.0
const JUMP_RADIUS := 39.0
const MOUSE := -2

var stick_center := Vector2(84, 316)
var jump_center := Vector2(331, 316)
var movement := Vector2.ZERO
var stick_id := -1
var jump_id := -1
var camera_fingers := {}


func _ready() -> void:
	mouse_filter = MOUSE_FILTER_IGNORE
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	resized.connect(_layout)
	get_window().focus_exited.connect(_reset)
	_layout()


func _layout() -> void:
	stick_center = Vector2(84, size.y - 84)
	jump_center = Vector2(size.x - 69, size.y - 84)
	_reset()


func _reset() -> void:
	stick_id = -1
	jump_id = -1
	movement = Vector2.ZERO
	camera_fingers.clear()
	queue_redraw()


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
		camera_fingers.erase(id)
	elif pos.distance_to(stick_center) <= STICK_RADIUS + 12:
		if stick_id == -1:
			stick_id = id
			_drag(id, pos)
	elif pos.distance_to(jump_center) <= JUMP_RADIUS + 10:
		if jump_id == -1:
			jump_id = id
			jump.emit()
	elif camera_fingers.size() < 2:
		camera_fingers[id] = pos
	queue_redraw()


func _drag(id: int, pos: Vector2) -> void:
	if id == stick_id:
		var offset := (pos - stick_center) / STICK_RADIUS
		movement = offset.limit_length() if offset.length() > 0.1 else Vector2.ZERO
		queue_redraw()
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
