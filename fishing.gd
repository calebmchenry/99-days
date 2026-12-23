extends Node3D

signal request(action: String, target: Vector3)

const WATER := ["38cdb3", "2eacd9", "4067d4", "9055c9", "e45493"]
const SCALES := ["9adf9d", "f5ca53", "5ec7de", "a89afb", "ff805c", "ffd66e"]

var rod := Node3D.new()
var tip := Vector3(0, 0.95, -1.45)
var marker := MeshInstance3D.new()
var line := MeshInstance3D.new()
var bobber := Node3D.new()
var alert := Label3D.new()
var chime := AudioStreamPlayer.new()
var target := Vector3.ZERO
var state := "idle"
var flight := 0.0
var launch := Vector3.ZERO


func _ready() -> void:
	add_child(rod)
	add_child(marker)
	add_child(line)
	add_child(bobber)
	add_child(chime)
	chime.stream = _bite_sound()
	var ring := TorusMesh.new()
	ring.inner_radius = 0.21
	ring.outer_radius = 0.28
	marker.mesh = ring
	marker.material_override = _paint(Color.WHITE)
	line.mesh = _shaft(0.012)
	line.material_override = _paint(Color("fff1d6"))
	var pole := MeshInstance3D.new()
	rod.add_child(pole)
	pole.mesh = _shaft(0.035)
	pole.material_override = _paint(Color("e7a046"))
	_connect_points(pole, -tip * 0.18, tip)
	for i in 2:
		var part := MeshInstance3D.new()
		part.mesh = _shaft(0.14)
		part.scale.y = 0.17
		part.position.y = i * 0.17
		part.material_override = _paint(Color.WHITE if i == 0 else Color("ff3a27"))
		bobber.add_child(part)
	bobber.add_child(alert)
	alert.text = "!"
	alert.font_size = 96
	alert.outline_size = 20
	alert.modulate = Color("ffe25b")
	alert.position.y = 0.95
	alert.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	alert.no_depth_test = true
	_update_visibility(false)


func _update_visibility(equipped: bool) -> void:
	rod.visible = equipped
	marker.visible = equipped and state == "idle"
	line.visible = state != "idle"
	bobber.visible = line.visible
	alert.visible = state == "bite"


func _paint(color: Color) -> StandardMaterial3D:
	var paint := StandardMaterial3D.new()
	paint.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	paint.albedo_color = color
	return paint


func _shaft(radius: float) -> CylinderMesh:
	var shape := CylinderMesh.new()
	shape.top_radius = radius
	shape.bottom_radius = radius
	shape.height = 1
	shape.radial_segments = 8
	return shape


func _connect_points(mesh: MeshInstance3D, a: Vector3, b: Vector3) -> void:
	var span := b - a
	mesh.position = (a + b) / 2
	mesh.basis = Basis(Quaternion(Vector3.UP, span.normalized())).scaled_local(Vector3(1, span.length(), 1))


func _bite_sound() -> AudioStreamWAV:
	var sound := AudioStreamWAV.new()
	sound.format = AudioStreamWAV.FORMAT_16_BITS
	sound.mix_rate = 22050
	var samples := PackedByteArray()
	samples.resize(2 * 6600)
	for i in 6600:
		var t := float(i % 3300) / 3300
		var wave := sin(TAU * t * (99 if i < 3300 else 148))
		samples.encode_s16(i * 2, int(16500 * wave * sin(PI * t)))
	sound.data = samples
	return sound


func use_pole() -> void:
	request.emit("cast" if state == "idle" else "hook", target)


func sync(data: Dictionary) -> void:
	state = data.state
	if state == "cast":
		target = Vector3(data.x, 0.16, data.z)
		launch = rod.transform * tip
		flight = 0
	elif state == "bite":
		chime.play()
	_update_visibility(rod.visible)


func track(pos: Vector3, yaw: float, pitch: float, ponds: Array, equipped: bool, delta: float) -> void:
	_update_visibility(equipped)
	if not equipped and state == "idle":
		return
	rod.rotation.y = yaw
	rod.position = pos + rod.basis * Vector3(0.43, 1, 0)
	var end := rod.transform * tip
	if state == "idle":
		var reach := clampf(2.8 / tan(-pitch), 1, 9)
		target = Vector3(pos.x, 0.12, pos.z) - rod.basis.z * reach
		marker.position = target
		var wet := ponds.any(func(p): return Vector2(p.x, p.z).distance_to(Vector2(target.x, target.z)) <= p.radius)
		marker.material_override.albedo_color = Color("fff46e") if wet else Color("ff7562")
		return
	flight = minf(1, flight + delta / 0.45)
	bobber.position = launch.lerp(target, flight)
	bobber.position.y += 5 * flight * (1 - flight)
	var bite := state == "bite"
	bobber.position.y += sin(Time.get_ticks_msec() * (0.025 if bite else 0.004)) * (0.12 if bite else 0.03)
	_connect_points(line, end, bobber.position + Vector3.UP * 0.24)
