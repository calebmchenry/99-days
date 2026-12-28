extends Control

signal craft(id: String)
signal shopping(active: bool)
signal blueprint(id: String)

const DETAILS := {
	"map": "Reveal ponds, supplies and hidden caches",
	"bandage": "Revive a teammate out in the forest",
	"wall": "Place a barrier that takes four hits",
	"trap": "Stop one raiding wolf",
	"garden": "Grow two shared meals every dawn",
	"shelter": "Keep rain from draining extra fuel",
	"fishing_pole": "Aim at water and hook on !",
	"axe": "Select in inventory to swing",
	"upgrade": "Unlock bed, tools and brick oven",
	"upgrade_3": "Unlock spear, bow and arrows",
	"spear": "Thrust at wildlife within 3 m",
	"bow": "Drag to aim, tap Shoot",
	"bed": "+1 day and heal 25 HP at dawn",
	"pickaxe": "Swing near large rocks for stone",
	"shovel": "Swing near red mounds for clay",
	"brick_oven": "Cook without fire for one extra meal",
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


func sync(bench: Dictionary, inventory: Dictionary) -> void:
	origin = Vector2(bench.x, bench.z)
	radius = bench.radius
	mapped = "map" in bench.built
	title.text = "Workbench  ·  Tier %d" % bench.tier
	supplies.text = "%d wood · %d stone · %d clay · Builds for all" % [inventory.wood, inventory.stone, inventory.get("clay", 0)]
	supplies.add_theme_font_size_override("font_size", 14)
	for recipe in bench.recipes:
		var id: String = recipe.id
		if not buttons.has(id):
			var button := _button("")
			button.add_theme_font_size_override("font_size", 15)
			button.custom_minimum_size.y = 60
			if recipe.get("place", false):
				button.pressed.connect(_choose_site.bind(id))
			else:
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


func _choose_site(id: String) -> void:
	_toggle(false)
	blueprint.emit(id)


func _draw() -> void:
	if panel.visible:
		draw_rect(Rect2(Vector2.ZERO, size), Color("051218aa"))
