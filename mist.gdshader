shader_type spatial;
render_mode unshaded, cull_disabled, depth_draw_never, fog_disabled;

uniform sampler2D clouds : repeat_enable, filter_linear_mipmap;
uniform vec3 mist : source_color;
uniform vec3 horizon : source_color;
uniform float radius;
varying vec3 world;

void vertex() {
	world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec2 drift = vec2(0.014, 0.008) * TIME;
	vec2 uv = world.xz * 0.066;
	float cloud = texture(clouds, uv + drift).r * 0.65
		+ texture(clouds, uv * 2.3 - drift).r * 0.35;
	float edge = length(world.xz) - radius;
	float haze = smoothstep(-1.6, 0.0, edge + cloud * 0.32);
	float high = smoothstep(1.0, 22.0, edge);
	ALBEDO = mix(mist * (0.78 + cloud * 0.44), horizon, high);
	ALPHA = haze;
}
