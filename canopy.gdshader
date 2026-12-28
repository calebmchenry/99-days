shader_type spatial;

// Leave a stippled window through scenery between the camera and the player.
// A cutout keeps the forest in the opaque pass on WebGL.
uniform vec3 focus;
uniform vec4 tint : source_color = vec4(0.0);
varying vec3 world_position;

void vertex() {
	world_position = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 ray = CAMERA_POSITION_WORLD - focus;
	float depth = dot(world_position - focus, ray) / dot(ray, ray);
	if (depth > 0.0 && depth < 1.0) {
		float separation = length(world_position - focus - depth * ray);
		if (separation < 1.6 && mod(floor(FRAGCOORD.x) + 2.0 * floor(FRAGCOORD.y), 7.0) > 0.5) {
			discard;
		}
	}
	ALBEDO = tint.a > 0.5 ? tint.rgb : COLOR.rgb;
	ROUGHNESS = 1.0;
}
