extends Node3D

var light := OmniLight3D.new()
var flames: Array[MeshInstance3D] = []
var sparks: Array[MeshInstance3D] = []
var time := 0.0
var strength := 1.0


func _piece(top: float, bottom: float, height: float, color: Color, glow := false) -> MeshInstance3D:
	var shape := CylinderMesh.new()
	shape.top_radius = top
	shape.bottom_radius = bottom
	shape.height = height
	shape.radial_segments = 6
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	if glow:
		material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	shape.material = material
	var piece := MeshInstance3D.new()
	piece.mesh = shape
	if glow:
		piece.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(piece)
	return piece


func _ready() -> void:
	_piece(1.35, 1.4, 0.04, Color("57382a"))
	for i in 12:
		var angle := TAU * i / 12
		var stone := _piece(0.22, 0.34, 0.32, Color("51515c").lightened(i % 3 * 0.09))
		stone.position = Vector3(sin(angle), 0.15, cos(angle)) * 1.13
		stone.rotation = Vector3(sin(i) * 0.18, angle, 0.14)
	for i in 4:
		var log_piece := _piece(0.15, 0.15, 1.45, Color("552615"))
		log_piece.rotation.z = PI / 2
		log_piece.position = Vector3(0, 0.18, 0.36 if i % 2 else -0.36)
		if i >= 2:
			log_piece.rotate_y(PI / 2)
			log_piece.position = log_piece.position.rotated(Vector3.UP, PI / 2) + Vector3.UP * 0.24
	for i in 9:
		var angle := TAU * i / 8
		var flame := _piece(0, 0.49 if i == 8 else 0.25, 1,
				[Color("ff6421"), Color("ffb32d"), Color("fff489")][i % 3], true)
		if i < 8:
			flame.position = Vector3(sin(angle), 0, cos(angle)) * 0.43
		flames.append(flame)
	for i in 14:
		sparks.append(_piece(0, 0.035, 0.1, Color("ffcd57"), true))
	add_child(light)
	light.position.y = 1.65
	light.light_color = Color("ff822f")
	light.omni_range = 8
	light.omni_attenuation = 0.65


func set_fuel(seconds: int, tier: int) -> void:
	strength = (1.0 + (tier - 1) * 0.09) * clampf(seconds / 35.0, 0.35, 1.0)
	light.visible = seconds > 0
	light.omni_range = 8 + tier
	for piece in flames + sparks:
		piece.visible = seconds > 0
	set_process(seconds > 0)


func _process(delta: float) -> void:
	time += delta
	light.light_energy = strength * (3.8 + 0.35 * sin(time * 9) + 0.22 * sin(time * 17))
	for i in flames.size():
		var flame := flames[i]
		flame.scale.y = (1.65 if i == 8 else 0.86 + 0.2 * sin(i * 4)) + 0.17 * sin(time * 8 + i)
		flame.scale.y *= strength
		flame.position.y = 0.46 + flame.scale.y * 0.5
		flame.rotation.z = sin(time * 5 + i) * 0.24
	for i in sparks.size():
		var age := fposmod(time * 0.65 + i * 0.381, 1.0)
		sparks[i].position = Vector3(sin(i * 7 + age * 3) * 0.57, 1 + age * 2.3, cos(i * 4) * 0.39)
		sparks[i].scale = Vector3.ONE * (1 - age)
