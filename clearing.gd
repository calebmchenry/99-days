extends Node3D

const RADII := [9.0, 15.0, 22.0]
const PLAYER_RADIUS := 0.43
var fire_tier := 1
var reveal_radius: float = RADII[0]
var fog := ShaderMaterial.new()
var rings: Array[Node3D] = []
var controls := preload("res://controls.gd").new()
var player := Node3D.new()
var camera := Camera3D.new()
var sun := DirectionalLight3D.new()
var sky := Environment.new()
var yaw := 0.0
var pitch := -0.56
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
	pill.radius = PLAYER_RADIUS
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
	add_child(preload("res://campfire.gd").new())
	_landscape()
	set_fire_tier(1)
	set_light(1)
	_follow()


func set_light(day: float) -> void:
	var dusk := 1 - absf(2 * day - 1)
	sky.background_color = Color("10233c").lerp(Color("87d2ed"), day).lerp(Color("e89579"), dusk)
	sky.fog_light_color = sky.background_color
	fog.set_shader_parameter("horizon", sky.background_color)
	fog.set_shader_parameter("mist", Color("344c77").lerp(Color("c0e2e8"), day).lerp(Color("db9d88"), dusk))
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
	ground = (ground + move.rotated(-yaw) * 5 * delta).limit_length(reveal_radius - PLAYER_RADIUS)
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
func _batch(parent: Node3D, shape: Mesh, transforms: Array[Transform3D], colors: Array[Color]) -> void:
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
	instance.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	parent.add_child(instance)


func set_fire_tier(tier: int) -> void:
	fire_tier = clampi(tier, 1, RADII.size())
	reveal_radius = RADII[fire_tier - 1]
	fog.set_shader_parameter("radius", reveal_radius)
	for i in rings.size():
		rings[i].visible = i < fire_tier


func _landscape() -> void:
	_mesh(self, _cylinder(65, 65, 1, 64), Vector3.DOWN * 0.5, Color("679852"))
	var clouds := NoiseTexture2D.new()
	clouds.noise = FastNoiseLite.new()
	clouds.seamless = true
	clouds.width = 256
	clouds.height = 256
	fog.shader = preload("res://mist.gdshader")
	fog.set_shader_parameter("clouds", clouds)
	var veil := MeshInstance3D.new()
	var plane := PlaneMesh.new()
	plane.size = Vector2(500, 500)
	veil.mesh = plane
	veil.position.y = 0.025
	veil.material_override = fog
	veil.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	add_child(veil)

	var rng := RandomNumberGenerator.new()
	rng.seed = 99
	var inner := 1.8
	for outer in RADII:
		var ring := Node3D.new()
		add_child(ring)
		rings.append(ring)
		_scatter(ring, rng, inner, outer)
		inner = outer


func _scatter(ring: Node3D, rng: RandomNumberGenerator, inner: float, outer: float) -> void:
	var patches: Array[Transform3D] = []
	var grass: Array[Color] = []
	var blades: Array[Transform3D] = []
	var tips: Array[Color] = []
	for i in int((outer * outer - inner * inner) * 1.3):
		var angle := rng.randf_range(0, TAU)
		var pos := Vector3(sin(angle), 0, cos(angle)) * sqrt(rng.randf_range(inner * inner, (outer - 0.65) ** 2))
		var radius := rng.randf_range(0.15, 0.62)
		patches.append(Transform3D(Basis.from_scale(Vector3(radius, 1, radius)), pos))
		grass.append(Color("568946").lerp(Color("739f50"), rng.randf()))
		if pos.length() > outer - 1.6:
			continue
		for j in range(-1, 2):
			var height := rng.randf_range(0.11, 0.32)
			var blade := Basis(Vector3.UP, angle) * Basis(Vector3.FORWARD, j * 0.48)
			blade = blade.scaled_local(Vector3(0.06, height, 0.06))
			blades.append(Transform3D(blade, pos + blade.y * 0.5))
			tips.append(Color("99bb58") if i % 4 else Color("41834e"))
	_batch(ring, _cylinder(1, 1, 0.018), patches, grass)
	_batch(ring, _cylinder(0, 1, 1, 4), blades, tips)
