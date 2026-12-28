extends Node3D

# Placeholder scenery for the shared structures, caches and rescue missions.
var world: Node3D
var places := {}
var cutaways := {}
var followers := {}
var preview: Node3D
var target := Vector2.ZERO


func _ready() -> void:
	world = get_parent()


func _box(node: Node3D, dimensions: Vector3, pos: Vector3, color: String) -> void:
	world._box(node, dimensions, pos, color)


func _sign(node: Node3D, text: String, height: float, tint := Color("fff1d6")) -> void:
	var label := Label3D.new()
	node.add_child(label)
	label.text = text
	label.modulate = tint
	label.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	label.font_size = 46
	label.outline_size = 10
	label.position.y = height
	label.visibility_range_end = 21
	label.no_depth_test = true


func sync(sites: Array, structures: Array) -> void:
	var remaining := {}
	followers.clear()
	for site in sites + structures:
		var key := "%s%d" % [site.kind, site.id]
		var node: Node3D = places.get(key)
		if node and node.get_meta("state") != site:
			node.queue_free()
			node = null
		if not node:
			node = _create(site)
			if site.kind in ["wall", "shelter", "tower", "cabin"]:
				_cutaway(node)
			node.set_meta("state", site)
			add_child(node)
			node.position = Vector3(site.x, 0, site.z)
			if site.get("saved", false):
				var angle: float = 0.62 * (site.tier - 2)
				node.position = Vector3(cos(angle) * 4.6, 0, -sin(angle) * 4.6)
			if not site.has("tier"):
				node.rotation.y = atan2(site.x, site.z)
		if site.has("carrier"):
			followers[int(site.carrier)] = node
		remaining[key] = node
	for key in places:
		if not remaining.has(key):
			places[key].queue_free()
	places = remaining


func _cutaway(node: Node3D) -> void:
	for part in node.get_children():
		if not part is MeshInstance3D:
			continue
		var tint: Color = part.material_override.albedo_color
		if not cutaways.has(tint):
			var material := ShaderMaterial.new()
			material.shader = world.canopy.shader
			material.set_shader_parameter("tint", tint)
			cutaways[tint] = material
		part.material_override = cutaways[tint]


func track(ground: Vector2) -> void:
	for node in places.values():
		if node.has_meta("roof"):
			var outside := ground.distance_squared_to(Vector2(node.position.x, node.position.z)) > 10
			node.get_meta("roof").visible = outside
	for id in followers:
		var carrier: Node3D = world.player if id in [world.local_id, world.carrier_id] else world.teammates.get(id)
		if carrier:
			var node: Node3D = followers[id]
			node.position = carrier.position + carrier.basis * Vector3(-0.57, 0.75, 0.08)
			node.rotation.y = carrier.rotation.y
	if not preview:
		return
	target = ground + Vector2.UP.rotated(-world.yaw) * 2.4
	preview.position = Vector3(target.x, 0, target.y)
	preview.rotation.y = atan2(target.x, target.y)
	var valid := target.length() >= 6 and target.length() <= 11
	if valid:
		for other in world.camp.structures:
			if target.distance_to(Vector2(other.x, other.z)) < 2.8:
				valid = false
		for other in world.trees + world.ponds + world.mound_data:
			if target.distance_to(Vector2(other.x, other.z)) < other.get("radius", 0) + 1.7:
				valid = false
	world.controls.can_place = valid
	preview.get_child(-1).material_override.albedo_color = Color("59ffad") if valid else Color("ff5252")


func start_build(id: String) -> void:
	cancel_build()
	world.controls.building = id
	preview = _create({"kind": id})
	add_child(preview)
	for part in preview.get_children():
		if part is MeshInstance3D:
			part.transparency = 0.44
	world._mesh(preview, world._cylinder(1.38, 1.38, 0.05, 32), Vector3.UP * 0.06, Color.WHITE)
	preview.get_child(-1).material_override.shading_mode = BaseMaterial3D.SHADING_MODE_UNSHADED
	world.controls.queue_redraw()


func cancel_build() -> void:
	if preview:
		preview.queue_free()
		preview = null
	world.controls.building = ""
	world.controls.queue_redraw()


func _create(site: Dictionary) -> Node3D:
	var node := Node3D.new()
	match site.kind:
		"rabbit":
			_rabbit(node, site)
		"tower", "cabin", "cache":
			_landmark(node, site)
		"wall":
			for i in 7:
				var x := (i - 3) * 0.36
				_box(node, Vector3(0.32, 1.5 - (i % 2) * 0.18, 0.25), Vector3(x, 0.75, 0), "af6130")
			for y in [0.3, 1.05]:
				_box(node, Vector3(2.6, 0.18, 0.4), Vector3(0, y, 0), "713b2c")
			if site.has("hits"):
				_sign(node, "Wall · %d/4" % site.hits, 1.9)
		"trap":
			_box(node, Vector3(1.8, 0.12, 1.4), Vector3.UP * 0.09, "594232")
			for x in [-0.6, 0, 0.6]:
				for z in [-0.42, 0.42]:
					world._mesh(node, world._cylinder(0, 0.17, 0.5, 4), Vector3(x, 0.4, z), Color("dce4e1"))
		"garden":
			_box(node, Vector3(2, 0.28, 1.8), Vector3.UP * 0.14, "aa6431")
			_box(node, Vector3(1.8, 0.12, 1.6), Vector3.UP * 0.25, "63412e")
			for x in [-0.6, 0, 0.6]:
				for z in [-0.4, 0.4]:
					world._mesh(node, world._cylinder(0.24, 0.1, 0.32, 5), Vector3(x, 0.43, z), Color("ef9231"))
					_box(node, Vector3(0.22, 0.36, 0.18), Vector3(x, 0.68, z), "a7d653")
		"shelter":
			for side in [-1, 1]:
				_box(node, Vector3(0.12, 2.45, 2), Vector3(0.53 * side, 1.03, 0), "d67546")
				node.get_child(-1).rotation.z = side * 0.48
				_box(node, Vector3(0.13, 2.28, 0.13), Vector3(0, 1.12, side), "694229")
			_box(node, Vector3(1.85, 0.09, 1.9), Vector3.UP * 0.09, "f7cd7a")
	return node


func _rabbit(node: Node3D, site: Dictionary) -> void:
	var tint: String = ["ffdeba", "c39068", "adbdc9", "fff1d6"][int(site.tier) - 2]
	_box(node, Vector3(0.55, 0.47, 0.67), Vector3.UP * 0.33, tint)
	_box(node, Vector3(0.48, 0.43, 0.45), Vector3(0, 0.65, 0.26), tint)
	_box(node, Vector3(0.22, 0.22, 0.2), Vector3(0, 0.43, -0.36), "fff1d6")
	for side in [-1, 1]:
		_box(node, Vector3(0.12, 0.45, 0.14), Vector3(side * 0.15, 1, 0.28), tint)
		_box(node, Vector3(0.07, 0.34, 0.04), Vector3(side * 0.15, 1, 0.35), "ef948f")
		_box(node, Vector3(0.08, 0.09, 0.05), Vector3(side * 0.14, 0.68, 0.48), "13242b")
	if not site.has("carrier"):
		_sign(node, site.name if site.get("saved", false) else site.name + " · Help!", 1.6, Color("ffc4ec"))


func _landmark(node: Node3D, site: Dictionary) -> void:
	if site.kind != "cache":
		var tower: bool = site.kind == "tower"
		var height := 4.6 if tower else 2.6
		for x in [-1.55, 1.55]:
			for z in [-1.35, 1.35]:
				_box(node, Vector3(0.25, height, 0.25), Vector3(x, height / 2, z), "6f412a")
		var roof := Node3D.new()
		node.add_child(roof)
		node.set_meta("roof", roof)
		_box(roof, Vector3(3.9, 0.22, 3.5), Vector3.UP * height, "563529")
		world._mesh(roof, world._cylinder(0.12, 2.9, 1.4, 4), Vector3.UP * (height + 0.72), Color("b95035"))
		roof.get_child(-1).rotation.y = PI / 4
		if tower:
			_box(roof, Vector3(3.5, 0.2, 3.1), Vector3.UP * 3.1, "b67339")
			for i in 8:
				_box(node, Vector3(1.0, 0.12, 0.14), Vector3(1.56, 0.3 + i * 0.37, 0), "db9649")
				node.get_child(-1).rotation.y = PI / 2
		else:
			for i in 6:
				var y := 0.21 + i * 0.4
				_box(node, Vector3(3.2, 0.37, 0.22), Vector3(0, y, -1.35), "ae713e")
				for x in [-1.55, 1.55]:
					if i in [2, 3]:
						continue
					_box(node, Vector3(0.18, 0.37, 2.7), Vector3(x, y, 0), "8a512f")
		_sign(roof, "Watchtower" if tower else "Abandoned cabin", height + 1.8)
		_cutaway(roof)
	_box(node, Vector3(1.2, 0.58, 0.76), Vector3.UP * 0.35, "954526")
	_box(node, Vector3(1.26, 0.22, 0.82), Vector3.UP * 0.75, "da8938")
	if site.get("open", false):
		node.get_child(-1).rotation.x = 1.3
		node.get_child(-1).position = Vector3(0, 1.02, -0.43)
	else:
		for x in [-0.42, 0.42]:
			_box(node, Vector3(0.14, 0.86, 0.85), Vector3(x, 0.45, 0), "ffcd49")
		_sign(node, "Treasure", 1.35, Color("ffdb61"))
