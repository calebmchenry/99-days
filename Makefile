GODOT ?= $(if $(wildcard /Applications/Godot.app/Contents/MacOS/Godot),/Applications/Godot.app/Contents/MacOS/Godot,godot)

.PHONY: play web serve test

play: web serve

web:
	mkdir -p build/web
	touch build/.gdignore
	"$(GODOT)" --headless --export-release Web build/web/index.html
	mv build/web/index.html build/web/game.html
	cp web/index.html build/web/index.html

server/node_modules/.package-lock.json: server/package.json server/package-lock.json
	npm ci --prefix server

serve: server/node_modules/.package-lock.json
	node server/index.js

test: web server/node_modules/.package-lock.json
	"$(GODOT)" --headless --script server/cycle_test.gd
	"$(GODOT)" --headless --script server/controls_test.gd
	"$(GODOT)" --headless --script server/fire_test.gd
	"$(GODOT)" --headless --script server/inventory_test.gd
	"$(GODOT)" --headless --script server/workbench_test.gd
	"$(GODOT)" --headless --script server/fishing_test.gd
	"$(GODOT)" --headless --script server/loss_test.gd
	"$(GODOT)" --headless --script server/adventure_test.gd
	npm test --prefix server
