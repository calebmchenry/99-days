extends Node3D

signal safety_changed(ground: Vector2)

signal pickup_requested(ground: Vector2)
signal carry_requested(ground: Vector2)
signal collect_requested(ground: Vector2)

const METERS_PER_TIER := 30.0
const MAX_TIER := 5
const START_SAFE_RADIUS := 10.0
const PLAYER_RADIUS := 0.43
var fire_tier := 1
var reveal_radius := METERS_PER_TIER
var safe_radius := START_SAFE_RADIUS
var safe_ring := MultiMeshInstance3D.new()
var fog := ShaderMaterial.new()
var rings: Array[Node3D] = []
var controls := preload("res://controls.gd").new()
var shop := preload("res://workbench.gd").new()
var bench: Node3D
var bed: Node3D
var oven: Node3D
var mounds := {}
var boulders := {}
var exposed := false
var player := Node3D.new()
var camera := Camera3D.new()
var carrier_id := 0
var carrier_position := Vector3.ZERO
var carrier_yaw := 0.0
var sun := DirectionalLight3D.new()
var sky := Environment.new()
var yaw := 0.0
var pitch := -0.56
var distance := 5.5
var vertical_speed := 0.0
const Fishing := preload("res://fishing.gd")
var fishing := Fishing.new()
var ponds: Array = []
var trees: Array = []
var spear := Node3D.new()
var bow := Node3D.new()
var flights := {}
var thrust := 0.0
var animals := {}
var destinations := {}
var threat := ""
var items_in_world: Array = []
var drop_center := Vector2.ZERO
var drops := {}
var pickup_radius := 0.0
var pickup_delay := 0.0


func _ready() -> void:
	add_child(fishing)
	controls.fish.connect(fishing.use_pole)
	controls.put_away.connect(func(): fishing.request.emit("cancel", Vector3.ZERO))
	shop.ponds = ponds
	add_child(controls)
	add_child(shop)
	shop.shopping.connect(controls.set_shopping)
	controls.orbit.connect(_orbit)
	controls.zoom.connect(_zoom)
	controls.jump.connect(_jump)
	add_child(player)
	player.position.z = 5
	var avatar := Node3D.new()
	player.add_child(avatar)
	avatar.position.y = 0.9
	_avatar(avatar)
	_weapons()
	controls.swing.connect(_thrust)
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
	_forest()
	_build_ponds()
	add_child(safe_ring)
	safe_ring.cast_shadow = GeometryInstance3D.SHADOW_CASTING_SETTING_OFF
	set_fire_tier(1)
	set_light(1)
	_follow()


func _avatar(parent: Node3D) -> void:
	var pill := CapsuleMesh.new()
	pill.height = 1.8
	pill.radius = PLAYER_RADIUS
	_mesh(parent, pill, Vector3.ZERO, Color("ffb348"))
	_mesh(parent, _cylinder(0.44, 0.44, 0.15, 32), Vector3.UP * 0.29, Color("be4930"))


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


func aim_range() -> float:
	return pow(18.0, inverse_lerp(-1.25, -0.04, pitch))


func _follow() -> void:
	var aiming := controls.selected == "bow" and not carrier_id
	var height := 2.55 if aiming else 1.1
	# Keep the center ray on the same torso-height point used by the server.
	var tilt := -atan2(player.position.y + height - 0.85, aim_range()) if aiming else pitch
	camera.rotation = Vector3(tilt, yaw, 0)
	camera.position = player.position + Vector3.UP * height + camera.basis.z * distance
	player.rotation.y = yaw
	bow.visible = aiming
	spear.visible = controls.selected == "spear" and not carrier_id


func _jump() -> void:
	if player.position.y == 0 and vertical_speed == 0:
		vertical_speed = 6.5


func follow_carrier(pose: Dictionary) -> void:
	carrier_position = Vector3(pose.x, pose.y, pose.z)
	carrier_yaw = pose.yaw
	if carrier_id != int(pose.id):
		carrier_id = int(pose.id)
		controls.hide()
		controls.set_process_input(false)
		shop.hide()
		player.position = carrier_position
		yaw = carrier_yaw
		_follow()


func _physics_process(delta: float) -> void:
	if carrier_id:
		var weight := 1.0 - exp(-18.0 * delta)
		player.position = player.position.lerp(carrier_position, weight)
		yaw = lerp_angle(yaw, carrier_yaw, weight)
		_follow()
	else:
		_move_player(delta)
	var ground := Vector2(player.position.x, player.position.z)
	if ground.distance_squared_to(drop_center) > 25:
		_refresh_drops(ground)
	var nearby := _update_drops(ground, delta)
	if not carrier_id:
		_update_action(nearby, ground)
	_move_animals(delta)
	_move_weapons(delta)


func _move_player(delta: float) -> void:
	var move := controls.movement
	if move == Vector2.ZERO:
		move = Input.get_vector("ui_left", "ui_right", "ui_up", "ui_down")
	if shop.panel.visible:
		move = Vector2.ZERO
	var ground := Vector2(player.position.x, player.position.z)
	ground = (ground + move.rotated(-yaw) * 5 * delta).limit_length(reveal_radius - PLAYER_RADIUS)
	for tree in trees:
		var trunk := Vector2(tree.x, tree.z)
		var offset := ground - trunk
		if offset.length() < PLAYER_RADIUS + 0.32:
			ground = trunk + offset.normalized() * (PLAYER_RADIUS + 0.32)
	for rock: Node3D in boulders.values():
		var center := Vector2(rock.position.x, rock.position.z)
		var offset := ground - center
		var clearance := rock.scale.x + PLAYER_RADIUS
		if offset.length() < clearance:
			ground = center + offset.normalized() * clearance
	for pond in ponds:
		var center := Vector2(pond.x, pond.z)
		var offset := ground - center
		if offset.length() < pond.radius + PLAYER_RADIUS:
			ground = center + offset.normalized() * (pond.radius + PLAYER_RADIUS)
	vertical_speed -= 17 * delta
	var height := maxf(0, player.position.y + vertical_speed * delta)
	if height == 0:
		vertical_speed = 0
	player.position = Vector3(ground.x, height, ground.y)
	var outside := ground.length() > safe_radius
	if outside != exposed:
		exposed = outside
		safety_changed.emit(ground)
	_follow()
	fishing.track(player.position, yaw, pitch, ponds, controls.selected == "fishing_pole", delta)
	shop.track(ground, yaw, reveal_radius)


func _update_action(nearby: String, ground: Vector2) -> void:
	if nearby == "body":
		controls.set_nearby_action("Carry", _carry)
	elif nearby == "rock":
		controls.set_nearby_action("Collect", _collect)
	elif shop.in_range(ground):
		controls.set_nearby_action("Build", shop.open)
	else:
		controls.set_nearby_action()


func _move_animals(delta: float) -> void:
	for id in animals:
		var body: Node3D = animals[id]
		var goal: Vector3 = destinations[id]
		if body.position.distance_squared_to(goal) > 0.0001:
			body.look_at(goal)
			var speed := 8.0 if body.has_meta("limbs") else 4.5
			body.position = body.position.move_toward(goal, speed * delta)
			if body.has_meta("limbs"):
				var stride := sin(Time.get_ticks_msec() * 0.016) * 0.65
				for limb in body.get_meta("limbs"):
					limb.rotation.x = stride
					stride = -stride


func sync_items(items: Array, radius: float, elapsed_ms := 0.0) -> void:
	pickup_radius = radius
	items_in_world = items
	for item in items:
		if item.has("origin"):
			item.landed_at = Time.get_ticks_msec() + item.origin.time + 700 - elapsed_ms
	_refresh_drops(Vector2(player.position.x, player.position.z))


# Keep all markers for the map, but only animate nearby supplies.
func _refresh_drops(ground: Vector2) -> void:
	drop_center = ground
	var remaining := {}
	for item in items_in_world:
		if ground.distance_squared_to(Vector2(item.x, item.z)) > 30 * 30:
			continue
		var id := int(item.id)
		if not drops.has(id):
			var drop := _make_drop(item.kind, int(item.get("quality", 1)))
			if item.kind == "body":
				drop.set_meta("body", true)
				drop.set_meta("safe", item.get("ready", false))
				var label := Label3D.new()
				label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
				label.position.y = 0.9
				label.text = "Player %d" % item.playerId
				if drop.get_meta("safe"):
					label.text += " · Revives at sunrise"
				drop.add_child(label)
			if item.get("smallRock", false):
				drop.set_meta("small_rock", true)
				drop.scale = Vector3(1.5, 1.2, 1.4)
			if item.has("origin") and item.landed_at > Time.get_ticks_msec():
				drop.set_meta("catch", item)
			add_child(drop)
			drop.position = Vector3(item.x, 0.23 if drop.has_meta("small_rock") else 0.55, item.z)
			if item.kind == "body":
				drop.position.y = PLAYER_RADIUS
			drops[id] = drop
		remaining[id] = drops[id]
	for id in drops:
		if not remaining.has(id):
			drops[id].queue_free()
	drops = remaining


func _make_drop(kind: String, quality := 1) -> Node3D:
	var drop := Node3D.new()
	if kind == "body":
		var avatar := Node3D.new()
		drop.add_child(avatar)
		_avatar(avatar)
		avatar.rotation.z = PI / 2
		return drop
	if kind == "fish":
		var body := SphereMesh.new()
		body.radius = 0.18
		body.height = 0.72
		var tint := Color(Fishing.SCALES[quality - 1])
		_mesh(drop, body, Vector3.ZERO, tint)
		_mesh(drop, _cylinder(0.04, 0.19, 0.22, 4), Vector3.DOWN * 0.37, tint.lightened(0.3))
		for side in [-1, 1]:
			_mesh(drop, _cylinder(0.035, 0.035, 0.06), Vector3(0.14 * side, 0.21, 0), Color("10232b"))
		drop.rotation.z = PI / 2
		drop.scale = Vector3.ONE * (0.85 + quality * 0.1)
	elif kind == "wood":
		var log_mesh := _cylinder(0.19, 0.19, 0.76)
		var end := _cylinder(0.15, 0.15, 0.78)
		_mesh(drop, log_mesh, Vector3.ZERO, Color("96421d"))
		_mesh(drop, end, Vector3.ZERO, Color("ffce78"))
		drop.rotation.z = 1.15
	elif kind == "clay":
		_mesh(drop, _cylinder(0.3, 0.19, 0.2, 7), Vector3.DOWN * 0.1, Color("bd5031"))
		_mesh(drop, _cylinder(0.18, 0.3, 0.22, 7), Vector3.UP * 0.11, Color("ff9964"))
	else:
		_mesh(drop, _cylinder(0.32, 0.22, 0.21, 6), Vector3.DOWN * 0.105, Color("768ba7"))
		_mesh(drop, _cylinder(0.18, 0.32, 0.23, 6), Vector3.UP * 0.115, Color("c8d9e9"))
	for part in drop.get_children():
		var material: StandardMaterial3D = part.material_override
		material.emission_enabled = true
		material.emission = material.albedo_color
		material.emission_energy_multiplier = 0.35
	return drop


func _carry() -> void:
	carry_requested.emit(Vector2(player.position.x, player.position.z))


func _collect() -> void:
	collect_requested.emit(Vector2(player.position.x, player.position.z))


func _update_drops(ground: Vector2, delta: float) -> String:
	var nearby := ""
	pickup_delay -= delta
	var time := Time.get_ticks_msec() * 0.001
	for id in drops:
		var drop: Node3D = drops[id]
		if drop.has_meta("body") or drop.has_meta("small_rock"):
			if ground.distance_to(Vector2(drop.position.x, drop.position.z)) <= pickup_radius:
				if drop.has_meta("body"):
					if not drop.get_meta("safe"):
						nearby = "body"
				elif nearby.is_empty():
					nearby = "rock"
			continue
		if drop.has_meta("catch"):
			var item: Dictionary = drop.get_meta("catch")
			var t := clampf(1 - (item.landed_at - Time.get_ticks_msec()) / 700.0, 0, 1)
			var start := Vector3(item.origin.x, 0.15, item.origin.z)
			drop.position = start.lerp(Vector3(item.x, 0.56, item.z), t)
			drop.position.y += 7 * t * (1 - t)
			drop.rotation.y = TAU * t
			if t < 1:
				continue
			drop.remove_meta("catch")
		drop.position.y = 0.56 + sin(time * 3 + id) * 0.1
		drop.rotation.y = time * 1.6 + id
		var pos := Vector2(drop.position.x, drop.position.z)
		if not carrier_id and pickup_delay <= 0 and ground.distance_to(pos) <= pickup_radius:
			# One request covers the entire radius. Wait for the shared snapshot.
			pickup_delay = 0.25
			pickup_requested.emit(ground)
	return nearby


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


func _update_safe_ring() -> void:
	var dots := MultiMesh.new()
	dots.transform_format = MultiMesh.TRANSFORM_3D
	var dot := _cylinder(0.12, 0.12, 0.012, 16)
	var material := StandardMaterial3D.new()
	material.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	material.albedo_color = Color("fff1ab")
	dot.material = material
	dots.mesh = dot
	dots.instance_count = roundi(TAU * safe_radius / 0.55)
	for i in dots.instance_count:
		var angle := TAU * i / dots.instance_count
		var pos := Vector3(sin(angle) * safe_radius, 0.035, cos(angle) * safe_radius)
		dots.set_instance_transform(i, Transform3D(Basis.IDENTITY, pos))
	safe_ring.multimesh = dots


func set_fire_tier(tier: int, map_tier := 0) -> void:
	tier = clampi(tier, 1, MAX_TIER)
	map_tier = clampi(map_tier, tier, MAX_TIER)
	if tier == fire_tier and reveal_radius == map_tier * METERS_PER_TIER and safe_ring.multimesh:
		return
	fire_tier = tier
	safe_radius = START_SAFE_RADIUS + (fire_tier - 1)
	_update_safe_ring()
	reveal_radius = METERS_PER_TIER * map_tier
	fog.set_shader_parameter("radius", reveal_radius)
	# Build scenery only when its ring is first revealed.
	while rings.size() < map_tier:
		var inner := rings.size() * METERS_PER_TIER
		var rng := RandomNumberGenerator.new()
		rng.seed = 99 + rings.size()
		var ring := Node3D.new()
		add_child(ring)
		rings.append(ring)
		_scatter(ring, rng, maxf(1.8, inner), inner + METERS_PER_TIER)
	for i in rings.size():
		rings[i].visible = i < map_tier


func _forest() -> void:
	if trees.is_empty():
		return
	var trunks: Array[Transform3D] = []
	var bark: Array[Color] = []
	var crowns: Array[Transform3D] = []
	var needles: Array[Color] = []
	for tree in trees:
		var base := Vector3(tree.x, 0, tree.z)
		var height := 1.0 + 0.14 * sin(base.x + base.z)
		trunks.append(Transform3D(Basis.IDENTITY, base + Vector3.UP * 1.4))
		bark.append(Color("794831"))
		for layer in 3:
			var width := 1.65 - layer * 0.34
			var center := base + Vector3.UP * (2.9 + layer * 0.94) * height
			var shape := Basis(Vector3.UP, base.x + layer * 0.4)
			shape = shape.scaled_local(Vector3(width, 2.55 * height, width))
			crowns.append(Transform3D(shape, center))
			needles.append(Color("175044").lerp(Color("589754"), layer * 0.42))
	_batch(self, _cylinder(0.2, 0.32, 2.8), trunks, bark)
	_batch(self, _cylinder(0, 1, 1), crowns, needles)


func _build_ponds() -> void:
	if ponds.is_empty():
		return
	var discs: Array[Transform3D] = []
	var colors: Array[Color] = []
	for pond in ponds:
		var water := Color(Fishing.WATER[int(pond.tier) - 1])
		var center := Vector3(pond.x, 0, pond.z)
		var radius: float = pond.radius
		var shades := [Color("e6ba78"), water.lightened(0.35), water, water.darkened(0.18)]
		for i in 4:
			var width: float = [radius + 0.35, radius, radius - 0.23, radius * 0.7][i]
			var shape := Basis.from_scale(Vector3(width, 1, width))
			discs.append(Transform3D(shape, center + Vector3.UP * (0.03 + 0.016 * i)))
			colors.append(shades[i])
		for i in 9:
			var angle := 2.4 * i + center.x
			var pos := center + Vector3(cos(angle), 0, sin(angle)) * radius * (0.25 + 0.07 * i)
			var glint := Basis.from_scale(Vector3(0.2 + i * 0.025, 1, 0.04))
			discs.append(Transform3D(glint, pos + Vector3.UP * 0.095))
			colors.append(water.lightened(0.55))
	_batch(self, _cylinder(1, 1, 0.012, 40), discs, colors)


func _landscape() -> void:
	var ground_radius := MAX_TIER * METERS_PER_TIER + 2.0
	_mesh(self, _cylinder(ground_radius, ground_radius, 1, 64), Vector3.DOWN * 0.5, Color("679852"))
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


func _scatter(ring: Node3D, rng: RandomNumberGenerator, inner: float, outer: float) -> void:
	var patches: Array[Transform3D] = []
	var grass: Array[Color] = []
	var blades: Array[Transform3D] = []
	var tips: Array[Color] = []
	var local_ponds := ponds.filter(func(p): return int(p.tier) == rings.size())
	for i in int((outer * outer - inner * inner) * 1.3):
		var angle := rng.randf_range(0, TAU)
		var pos := Vector3(sin(angle), 0, cos(angle)) * sqrt(rng.randf_range(inner * inner, (outer - 0.65) ** 2))
		var on_bank := false
		for pond in local_ponds:
			var margin: float = pond.radius + 0.35
			if Vector2(pos.x, pos.z).distance_squared_to(Vector2(pond.x, pond.z)) < margin * margin:
				on_bank = true
				break
		if on_bank:
			continue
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


func _box(parent: Node3D, dimensions: Vector3, pos: Vector3, color: String) -> void:
	var box := BoxMesh.new()
	box.size = dimensions
	_mesh(parent, box, pos, Color(color))


func sync_deposits(clay: Array, stone: Array) -> void:
	mounds = _sync_deposits(mounds, clay, "clay")
	boulders = _sync_deposits(boulders, stone, "stone")


func _sync_deposits(nodes: Dictionary, snapshot: Array, kind: String) -> Dictionary:
	var remaining := {}
	for deposit in snapshot:
		var id := int(deposit.id)
		if not nodes.has(id):
			var node := Node3D.new()
			add_child(node)
			node.position = Vector3(deposit.x, 0, deposit.z)
			if kind == "stone":
				_mesh(node, _cylinder(1.0, 1.12, 0.6, 7), Vector3.UP * 0.3, Color("526480"))
				_mesh(node, _cylinder(0.64, 1.0, 0.8, 7), Vector3.UP, Color("859bb7"))
				_mesh(node, _cylinder(0.28, 0.64, 0.27, 7), Vector3.UP * 1.535, Color("c8d9e9"))
				node.rotation.y = id * 2.4
			else:
				_mesh(node, _cylinder(0.79, 1.1, 0.36, 9), Vector3.UP * 0.18, Color("963e2b"))
				_mesh(node, _cylinder(0.46, 0.8, 0.36, 8), Vector3.UP * 0.54, Color("ce6040"))
				_mesh(node, _cylinder(0.23, 0.48, 0.18, 7), Vector3(0.05, 0.81, 0), Color("f59161"))
			nodes[id] = node
		var count := int(deposit[kind])
		var scale_factor := 1.0 if count > 4 else (0.75 if count > 2 else 0.5)
		nodes[id].scale = Vector3.ONE * scale_factor
		remaining[id] = nodes[id]
	for id in nodes:
		if not remaining.has(id):
			nodes[id].queue_free()
	return remaining


func sync_workbench(data: Dictionary) -> void:
	controls.arrows = int(data.workbench.get("arrows", 0))
	shop.sync(data.workbench, data.inventory, data.items)
	if not bench:
		bench = Node3D.new()
		add_child(bench)
		bench.position = Vector3(shop.origin.x, 0, shop.origin.y)
		for x in [-0.8, 0.8]:
			for z in [-0.35, 0.35]:
				_box(bench, Vector3(0.16, 1, 0.16), Vector3(x, 0.5, z), "773d24")
		for z in [-0.36, 0, 0.36]:
			_box(bench, Vector3(2, 0.16, 0.34), Vector3(0, 1, z), "cd813e")
		_box(bench, Vector3(1.8, 0.14, 0.8), Vector3(0, 0.28, 0), "98552e")
		_box(bench, Vector3(0.7, 0.02, 0.6), Vector3(-0.4, 1.09, 0), "ffedbf")
		_box(bench, Vector3(0.1, 0.1, 0.7), Vector3(0.5, 1.15, 0), "773d24")
		_box(bench, Vector3(0.42, 0.18, 0.17), Vector3(0.5, 1.18, -0.3), "768ba7")
		var sign := Label3D.new()
		sign.text = "Workbench"
		sign.billboard = BaseMaterial3D.BILLBOARD_ENABLED
		sign.position.y = 1.7
		bench.add_child(sign)
	if "bed" in data.workbench.built and not bed:
		bed = Node3D.new()
		add_child(bed)
		bed.position = Vector3(3, 0, 1)
		_box(bed, Vector3(1.3, 0.32, 2.2), Vector3.UP * 0.16, "773d24")
		_box(bed, Vector3(1.2, 0.23, 2.1), Vector3.UP * 0.43, "309a90")
		_box(bed, Vector3(1, 0.15, 0.46), Vector3(0, 0.6, -0.72), "fff1d6")
	if "brick_oven" in data.workbench.built and not oven:
		oven = Node3D.new()
		add_child(oven)
		oven.position = Vector3(-3, 0, -2)
		oven.rotation.y = 0.45
		_box(oven, Vector3(1.9, 0.45, 1.6), Vector3.UP * 0.225, "6c6870")
		_box(oven, Vector3(1.62, 0.75, 1.35), Vector3.UP * 0.82, "48282a")
		for row in 3:
			for side in [-1, 1]:
				_box(oven, Vector3(0.4, 0.23, 1.45), Vector3(side * 0.63, 0.57 + row * 0.25, 0), "bd5031")
		_box(oven, Vector3(1.8, 0.24, 1.5), Vector3.UP * 1.31, "dd7448")
		_box(oven, Vector3(0.46, 0.55, 0.46), Vector3(0, 1.7, -0.36), "9f432e")


func sync_animals(snapshot: Array) -> void:
	threat = ""
	destinations.clear()
	for animal in snapshot:
		var id := int(animal.id)
		var goal := Vector3(animal.x, 0, animal.z)
		destinations[id] = goal
		if not animals.has(id):
			var body := _deer() if animal.kind == "deer" else _animal(animal.kind == "bear")
			add_child(body)
			body.position = goal
			body.rotation.y = id * 2.4
			animals[id] = body
		if animal.chasing:
			if animal.kind == "deer" or threat not in ["Bear", "Deer"]:
				threat = animal.kind.capitalize()
			var body: Node3D = animals[id]
			var target := Vector3(player.position.x, 0, player.position.z)
			if body.position.distance_squared_to(target) > 0.01:
				body.look_at(target)
	for id in animals.keys():
		if not destinations.has(id):
			animals[id].queue_free()
			animals.erase(id)


func _animal(bear: bool) -> Node3D:
	var body := Node3D.new()
	var fur := "78432b" if bear else "56647a"
	var muzzle := "d79a61" if bear else "dce4ea"
	if bear:
		body.scale = Vector3(1.65, 1.45, 1.4)
	else:
		_box(body, Vector3(0.17, 0.18, 0.65), Vector3(0, 0.69, 0.81), fur)
		body.get_child(0).rotation.x = 0.5
	_box(body, Vector3(0.62, 0.68 if bear else 0.5, 1.24), Vector3(0, 0.69, 0), fur)
	_box(body, Vector3(0.55, 0.51, 0.52), Vector3(0, 0.99, -0.58), fur)
	_box(body, Vector3(0.33, 0.22, 0.31), Vector3(0, 0.9, -0.92), muzzle)
	_box(body, Vector3(0.17, 0.12, 0.08), Vector3(0, 0.97, -1.07), "201c25")
	for side in [-1, 1]:
		var x: float = side * 0.19
		for z in [-0.42, 0.42]:
			_box(body, Vector3(0.19, 0.54, 0.21), Vector3(x, 0.27, z), fur)
		if bear:
			_box(body, Vector3(0.16, 0.16, 0.15), Vector3(x, 1.28, -0.56), fur)
		else:
			_mesh(body, _cylinder(0, 0.15, 0.32, 4), Vector3(x, 1.36, -0.57), Color(fur))
		_box(body, Vector3(0.09, 0.065, 0.04), Vector3(x, 1.09, -0.85), "ffad32")
		body.get_child(-1).material_override.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	return body


func _deer() -> Node3D:
	var body := Node3D.new()
	var limbs := []
	var fur := "52332d"
	var bone := "efd9aa"
	_box(body, Vector3(0.68, 1.08, 0.45), Vector3(0, 1.7, 0), fur)
	_box(body, Vector3(0.32, 0.68, 0.33), Vector3(0, 2.3, -0.09), fur)
	_box(body, Vector3(0.52, 0.62, 0.53), Vector3(0, 2.72, -0.21), bone)
	_box(body, Vector3(0.36, 0.29, 0.48), Vector3(0, 2.56, -0.62), bone)
	_box(body, Vector3(0.27, 0.16, 0.1), Vector3(0, 2.6, -0.86), "241c24")
	for side: float in [-1.0, 1.0]:
		var leg := Node3D.new()
		var arm := Node3D.new()
		body.add_child(leg)
		body.add_child(arm)
		leg.position = Vector3(side * 0.21, 1.24, 0)
		arm.position = Vector3(side * 0.45, 2.2, 0)
		limbs.append_array([leg, arm] if side < 0 else [arm, leg])
		_box(leg, Vector3(0.2, 1.24, 0.23), Vector3(0, -0.62, 0), fur)
		_box(arm, Vector3(0.17, 1.35, 0.2), Vector3(0, -0.67, 0), fur)
		_box(body, Vector3(0.13, 0.1, 0.05), Vector3(side * 0.15, 2.8, -0.49), "ff3025")
		body.get_child(-1).material_override.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
		_box(body, Vector3(0.11, 1.12, 0.11), Vector3(side * 0.59, 3.32, -0.15), bone)
		body.get_child(-1).rotation.z = -side * 0.85
		for tine in 3:
			_box(body, Vector3(0.08, 0.46, 0.08), Vector3(side * (0.38 + tine * 0.28), 3.34 + tine * 0.24, -0.15), bone)
	body.set_meta("limbs", limbs)
	return body


func _weapons() -> void:
	player.add_child(spear)
	_box(spear, Vector3(0.07, 0.07, 2.2), Vector3.ZERO, "d88a42")
	_mesh(spear, _cylinder(0, 0.14, 0.4, 5), Vector3.FORWARD * 1.3, Color("c8d9e9"))
	spear.get_child(-1).rotation.x = -PI / 2
	player.add_child(bow)
	bow.position = Vector3(0.48, 1.2, -0.5)
	_box(bow, Vector3(0.07, 0.38, 0.08), Vector3.ZERO, "773d24")
	for side: float in [-1.0, 1.0]:
		_box(bow, Vector3(0.06, 0.65, 0.07), Vector3(0, side * 0.45, 0.15), "dc954c")
		bow.get_child(-1).rotation.x = side * 0.52
	_box(bow, Vector3(0.02, 1.46, 0.02), Vector3.BACK * 0.31, "fff1d6")


func _thrust(tool: String) -> void:
	if tool == "spear" and thrust <= 0:
		thrust = 0.55


func combat_event(data: Dictionary) -> void:
	var id := int(data.id)
	match data.type:
		"arrow":
			controls.arrows = int(data.arrows)
			controls.queue_redraw()
			shop.set_arrows(controls.arrows)
			var arrow := Node3D.new()
			add_child(arrow)
			arrow.position = Vector3(data.x, data.y, data.z)
			_box(arrow, Vector3(0.05, 0.05, 0.9), Vector3.BACK * 0.45, "ffce78")
			_box(arrow, Vector3(0.16, 0.16, 0.2), Vector3.BACK * 0.8, "ff693c")
			for part in arrow.get_children():
				part.material_override.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
			flights[id] = {"node": arrow, "velocity": Vector3(data.vx, data.vy, data.vz), "gravity": data.gravity}
		"impact":
			if flights.has(id):
				flights[id].node.queue_free()
				flights.erase(id)
		"hit":
			if animals.has(id):
				var body: Node3D = animals[id]
				if data.killed:
					body.queue_free()
					animals.erase(id)
					destinations.erase(id)
				else:
					var flash := body.create_tween()
					var normal := body.scale
					body.scale *= 1.15
					flash.tween_property(body, "scale", normal, 0.14)


func _move_weapons(delta: float) -> void:
	thrust = maxf(0, thrust - delta)
	spear.position = Vector3(0.46, 1, -0.48 - sin(thrust / 0.55 * PI) * 1.02)
	for flight in flights.values():
		var arrow: Node3D = flight.node
		var acceleration := Vector3.DOWN * float(flight.gravity)
		arrow.position += flight.velocity * delta + acceleration * delta * delta * 0.5
		flight.velocity += acceleration * delta
		arrow.look_at(arrow.position + flight.velocity)
