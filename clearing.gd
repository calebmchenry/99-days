extends Node3D

const RADIUS := 18.0
var controls := preload("res://controls.gd").new()
var player := Node3D.new()
var camera := Camera3D.new()
var sun := DirectionalLight3D.new()
var sky := Environment.new()
var yaw := 0.0
var pitch := -0.32
var distance := 5.5
var vertical_speed := 0.0


func _ready() -> void:
	add_child(controls)
	controls.orbit.connect(_orbit)
	controls.zoom.connect(_zoom)
	controls.jump.connect(_jump)
	add_child(player)
	player.position.z = 5
	var pill := CapsuleMesh.new()
	pill.height = 1.8
	pill.radius = 0.43
	_mesh(player, pill, Vector3.UP * 0.9, Color("ffb348"))
	_mesh(player, _cylinder(0.44, 0.44, 0.15, 32), Vector3.UP * 1.19, Color("be4930"))
	add_child(camera)
	camera.environment = sky
	sky.background_mode = Environment.BG_COLOR
	sky.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR
	sky.fog_enabled = true
	sky.fog_density = 0.007
	add_child(sun)
	sun.rotation_degrees = Vector3(-52, -35, 0)
	sun.shadow_enabled = true
	sun.directional_shadow_max_distance = 40
	set_light(1)
	_landscape()
	_follow()


func set_light(day: float) -> void:
	var dusk := 1 - absf(2 * day - 1)
	sky.background_color = Color("10233c").lerp(Color("87d2ed"), day).lerp(Color("e89579"), dusk)
	sky.fog_light_color = sky.background_color
	sky.ambient_light_color = Color("506aa1").lerp(Color("bad3ee"), day)
	sky.ambient_light_energy = lerpf(0.52, 0.30, day)
	sun.light_color = Color("789bea").lerp(Color("fff3c9"), day).lerp(Color("ff9859"), dusk)
	sun.light_energy = lerpf(0.32, 0.50, day)


func _orbit(delta: Vector2) -> void:
	yaw -= delta.x * 0.008
	pitch = clampf(pitch - delta.y * 0.006, -1.25, -0.04)
	_follow()


func _zoom(factor: float) -> void:
	distance = clampf(distance * factor, 3.0, 10.0)
	_follow()


func _follow() -> void:
	camera.rotation = Vector3(pitch, yaw, 0)
	camera.position = player.position + Vector3.UP * 1.1 + camera.basis.z * distance


func _jump() -> void:
	if player.position.y == 0 and vertical_speed == 0:
		vertical_speed = 6.5


func _physics_process(delta: float) -> void:
	var move := controls.movement
	if move == Vector2.ZERO:
		move = Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down")
	var ground := Vector2(player.position.x, player.position.z)
	ground = (ground + move.rotated(-yaw) * 5 * delta).limit_length(RADIUS)
	vertical_speed -= 17 * delta
	var height := maxf(0, player.position.y + vertical_speed * delta)
	if height == 0:
		vertical_speed = 0
	player.position = Vector3(ground.x, height, ground.y)
	_follow()


func _cylinder(top: float, bottom: float, height: float, sides := 8) -> CylinderMesh:
	var shape := CylinderMesh.new()
	shape.top_radius = top
	shape.bottom_radius = bottom
	shape.height = height
	shape.radial_segments = sides
	return shape


func _mesh(parent: Node3D, shape: Mesh, pos: Vector3, color: Color) -> void:
	var instance := MeshInstance3D.new()
	var material := StandardMaterial3D.new()
	material.albedo_color = color
	instance.material_override = material
	instance.mesh = shape
	instance.position = pos
	parent.add_child(instance)


# Batch repeated scenery into one draw per shape on mobile.
func _batch(shape: Mesh, transforms: Array[Transform3D], colors: Array[Color]) -> void:
	var material := StandardMaterial3D.new()
	material.vertex_color_use_as_albedo = true
	shape.material = material
	var batch := MultiMesh.new()
	batch.transform_format = MultiMesh.TRANSFORM_3D
	batch.use_colors = true
	batch.mesh = shape
	batch.instance_count = transforms.size()
	for i in transforms.size():
		batch.set_instance_transform(i, transforms[i])
		batch.set_instance_color(i, colors[i])
	var instance := MultiMeshInstance3D.new()
	instance.multimesh = batch
	add_child(instance)


func _landscape() -> void:
	_mesh(self, _cylinder(65, 65, 1, 48), Vector3.DOWN * 0.52, Color("538559"))
	_mesh(self, _cylinder(RADIUS, RADIUS, 0.1, 64), Vector3.DOWN * 0.05, Color("68964e"))
	var rng := RandomNumberGenerator.new()
	rng.seed = 99
	var trunks: Array[Transform3D] = []
	var bark: Array[Color] = []
	var crowns: Array[Transform3D] = []
	var needles: Array[Color] = []
	# Keep the tallest scenery outside the full camera sweep.
	for i in 64:
		var angle := TAU * i / 64
		var base := Vector3(sin(angle), 0, cos(angle)) * rng.randf_range(32, 40)
		var h := rng.randf_range(6, 14)
		var tint := Color("154746").lerp(Color("358363"), rng.randf())
		var trunk := Basis.from_scale(Vector3(1, h * 0.4, 1))
		trunks.append(Transform3D(trunk, base + Vector3.UP * h * 0.2))
		bark.append(Color("694738"))
		for tier in 2:
			var center := base + Vector3.UP * h * (0.47 + 0.25 * tier)
			var scale_by := Vector3(3.6 - tier, h * 0.58, 3.6 - tier)
			crowns.append(Transform3D(Basis.from_scale(scale_by), center))
			needles.append(tint.lightened(tier * 0.1))
	_batch(_cylinder(0.4, 0.7, 1), trunks, bark)
	_batch(_cylinder(0, 1, 1), crowns, needles)

	var patches: Array[Transform3D] = []
	var grass: Array[Color] = []
	for i in 90:
		var pos := Vector3(rng.randf_range(-20, 20), 0, rng.randf_range(-20, 20))
		var radius := rng.randf_range(0.15, 0.65)
		patches.append(Transform3D(Basis.from_scale(Vector3(radius, 1, radius)), pos))
		grass.append(Color("5c8945"))
	_batch(_cylinder(1, 1, 0.018), patches, grass)
