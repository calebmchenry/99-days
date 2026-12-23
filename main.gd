extends Control

var socket := WebSocketPeer.new()
var endpoint: String
var retry_at := -1
var status := "Connecting…"
var detail := ""


func _ready() -> void:
	if not OS.has_feature("web"):
		_set_status("Browser playtest", "Run make play and open the network URL")
		set_process(false)
		return
	var location = JavaScriptBridge.get_interface("location")
	endpoint = "wss://" + location.host + "/session"
	socket.connect_to_url(endpoint)


func _process(_delta: float) -> void:
	socket.poll()
	match socket.get_ready_state():
		WebSocketPeer.STATE_CLOSED:
			var now := Time.get_ticks_msec()
			if retry_at < 0:
				_set_status("Disconnected", "Reconnecting…")
				retry_at = now + 2000
			elif now >= retry_at:
				retry_at = -1
				socket = WebSocketPeer.new()
				socket.connect_to_url(endpoint)
		WebSocketPeer.STATE_OPEN:
			while socket.get_available_packet_count() > 0:
				var data = JSON.parse_string(socket.get_packet().get_string_from_utf8())
				if data is Dictionary and data.get("type") == "presence":
					var count := int(data.players)
					var label := "1 player" if count == 1 else "%d players" % count
					_set_status("Connected  ·  Player %d" % data.id, label + " at camp")


func _set_status(message: String, summary: String) -> void:
	status = message
	detail = summary
	queue_redraw()


func _draw() -> void:
	draw_rect(Rect2(Vector2.ZERO, size), Color("10232b"))
	draw_set_transform(size / 2)
	for i in range(-2, 3):
		if i == 0:
			continue
		var x := i * 42
		var y := -75 - 19 * absi(i)
		for offset in [0, 17, 34]:
			draw_colored_polygon(PackedVector2Array([
				Vector2(x, y + offset), Vector2(x - 22, y + offset + 35),
				Vector2(x + 22, y + offset + 35)
			]), Color("357065"))
	draw_colored_polygon(PackedVector2Array([
		Vector2(-19, -32), Vector2(-13, -56), Vector2(-7, -48),
		Vector2(2, -78), Vector2(19, -32)
	]), Color("ff9752"))
	draw_line(Vector2(-22, -28), Vector2(22, -28), Color("ffda91"), 5)
	_center_text("99 Days", 38, 48, Color("fff1d6"))
	_center_text(status, 87, 19, Color("91e7be"))
	_center_text(detail, 116, 16, Color("bed2d5"))


func _center_text(value: String, y: int, height: int, color: Color) -> void:
	draw_string(ThemeDB.fallback_font, Vector2(-200, y), value,
			HORIZONTAL_ALIGNMENT_CENTER, 400, height, color)
