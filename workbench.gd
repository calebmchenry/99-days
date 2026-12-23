extends Control

signal craft(id: String)
signal shopping(active: bool)

const DETAILS := {
	"map": "Show supplies on a minimap",
	"fishing_pole": "Aim at water and hook on !",
	"axe": "Select in inventory to swing",
	"upgrade": "Unlock bed, tools and brick oven",
	"upgrade_3": "Unlock spear, bow and arrows",
	"spear": "Thrust at wildlife within 3 m",
	"bow": "Drag to aim, tap Shoot",
	"bed": "Heal 25 HP in camp at dawn",
	"pickaxe": "Swing near large rocks for stone",
	"shovel": "Swing near red mounds for clay",
	"brick_oven": "Build a brick oven beside camp",
}

var panel := PanelContainer.new()
var title := Label.new()
var supplies := Label.new()
var rows := VBoxContainer.new()
var buttons := {}
var arrow_recipe := ""
var origin := Vector2.ZERO
var radius := 0.0
var mapped := false
var ponds := []
var markers := []
var player := Vector2.ZERO
var facing := 0.0
var map_radius := 30.0


func _style(color: String) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = Color(color)
	style.set_corner_radius_all(10)
	style.set_content_margin_all(8)
	return style


func _button(caption: String) -> Button:
	var button := Button.new()
	button.text = caption
	button.focus_mode = FOCUS_NONE
	button.custom_minimum_size.y = 44
	button.add_theme_stylebox_override("normal", _style("ffb456"))
	button.add_theme_stylebox_override("hover", _style("ffce78"))
	button.add_theme_stylebox_override("pressed", _style("ed9440"))
	button.add_theme_stylebox_override("disabled", _style("203b42"))
	for state in ["font_color", "font_hover_color", "font_pressed_color"]:
		button.add_theme_color_override(state, Color("10232b"))
	button.add_theme_color_override("font_disabled_color", Color("c1d6d3"))
	return button


func _ready() -> void:
	set_anchors_and_offsets_preset(PRESET_FULL_RECT)
	mouse_filter = MOUSE_FILTER_IGNORE
	add_child(panel)
	panel.hide()
	panel.add_theme_stylebox_override("panel", _style("10232b"))
	var column := VBoxContainer.new()
	panel.add_child(column)
	var header := HBoxContainer.new()
	column.add_child(header)
	title.size_flags_horizontal = SIZE_EXPAND_FILL
	title.add_theme_font_size_override("font_size", 20)
	header.add_child(title)
	var close := _button(" Close ")
	header.add_child(close)
	close.pressed.connect(_toggle.bind(false))
	column.add_child(supplies)
	supplies.add_theme_color_override("font_color", Color("b6e6d5"))
	var scroll := ScrollContainer.new()
	column.add_child(scroll)
	scroll.horizontal_scroll_mode = ScrollContainer.SCROLL_MODE_DISABLED
	scroll.size_flags_vertical = SIZE_EXPAND_FILL
	rows.size_flags_horizontal = SIZE_EXPAND_FILL
	scroll.add_child(rows)
	resized.connect(_layout)
	_layout()


func _layout() -> void:
	panel.size = Vector2(420, 506).min(size - Vector2(16, 16))
	panel.position = (size - panel.size) / 2
	queue_redraw()


func in_range(ground: Vector2) -> bool:
	return radius > 0 and ground.distance_to(origin) <= radius


func open() -> void:
	_toggle(true)


func _toggle(active: bool) -> void:
	panel.visible = active
	shopping.emit(active)
	queue_redraw()


func sync(bench: Dictionary, inventory: Dictionary, items: Array) -> void:
	origin = Vector2(bench.x, bench.z)
	radius = bench.radius
	mapped = "map" in bench.built
	markers = items
	title.text = "Workbench  ·  Tier %d" % bench.tier
	supplies.text = "%d wood · %d stone · %d clay · Builds for all" % [inventory.wood, inventory.stone, inventory.get("clay", 0)]
	supplies.add_theme_font_size_override("font_size", 14)
	for recipe in bench.recipes:
		var id: String = recipe.id
		if not buttons.has(id):
			var button := _button("")
			button.add_theme_font_size_override("font_size", 15)
			button.custom_minimum_size.y = 60
			button.pressed.connect(craft.emit.bind(id))
			rows.add_child(button)
			buttons[id] = button
		var row: Button = buttons[id]
		var owned: bool = id in bench.built
		var locked: bool = bench.tier < recipe.tier
		var affordable := true
		var materials := PackedStringArray()
		for kind in ["wood", "stone", "clay"]:
			var amount := int(recipe.get(kind, 0))
			if amount > 0:
				materials.append("%d %s" % [amount, kind])
				if inventory.get(kind, 0) < amount:
					affordable = false
		row.disabled = owned or locked or not affordable
		var label := "Upgrade to tier 2" if id == "upgrade" else id.capitalize()
		if id == "upgrade_3":
			label = "Upgrade to tier 3"
		elif id == "arrows":
			label = "%d arrows" % recipe.count
		var cost := " + ".join(materials)
		if owned:
			cost = "Built"
		elif locked:
			cost = "Tier %d" % recipe.tier
		var heading := "%s   ·   %s" % [label, cost]
		if id == "arrows":
			arrow_recipe = heading
		else:
			row.text = heading + "\n" + DETAILS[id]
	set_arrows(int(bench.get("arrows", 0)))
	queue_redraw()


func set_arrows(count: int) -> void:
	if buttons.has("arrows"):
		var row: Button = buttons.arrows
		row.text = arrow_recipe + "\nCamp supply · %d arrows" % count


func track(ground: Vector2, yaw: float, extent: float) -> void:
	if mapped and (player != ground or facing != yaw or map_radius != extent):
		player = ground
		facing = yaw
		map_radius = extent
		queue_redraw()


func _draw() -> void:
	if panel.visible:
		draw_rect(Rect2(Vector2.ZERO, size), Color("051218aa"))
	elif mapped:
		draw_set_transform(Vector2(60, 116), facing)
		draw_circle(Vector2.ZERO, 49, Color("10232beb"))
		draw_arc(Vector2.ZERO, 49, 0, TAU, 64, Color("b6e6d5"), 2, true)
		var scale_factor := 46.0 / map_radius
		var marker_radius := clampf(scale_factor * 1.5, 0.8, 2.0)
		for item in markers:
			if item.kind == "body":
				if not item.get("ready", false):
					draw_circle(Vector2(item.x, item.z) * scale_factor, 3.5, Color("ff4559"))
				continue
			var tint := Color("ffce78") if item.kind == "wood" else Color("bbcdeb")
			if item.kind == "clay":
				tint = Color("ff9964")
			draw_circle(Vector2(item.x, item.z) * scale_factor, marker_radius, tint)
		for pond in ponds:
			var water := Color(preload("res://fishing.gd").WATER[int(pond.tier) - 1])
			var point := Vector2(pond.x, pond.z) * scale_factor
			draw_circle(point, 3.3, Color("10232b"))
			draw_circle(point, 2.6, water)
		draw_circle(Vector2.ZERO, 4, Color("ff702e"))
		draw_circle(player * scale_factor, 3.5, Color("52ffbf"))
