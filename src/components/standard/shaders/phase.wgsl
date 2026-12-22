@group(0) @binding(0) var phaseMap: texture_2d<f32>;
@group(0) @binding(1) var lightMap: texture_2d<f32>;
@group(0) @binding(2) var palette: texture_2d<f32>;
@group(0) @binding(3) var linearFilter: sampler;
@group(0) @binding(4) var<uniform> params: vec4f;

struct Vertex { @builtin(position) pos: vec4f, @location(0) uv: vec2f }
@vertex fn vs(@builtin(vertex_index) id: u32) -> Vertex {
  let p = vec2f(f32(id & 2u),f32((id << 1u) & 2u));
  return Vertex(vec4f(p*2.0-1.0,0,1),vec2f(p.x,1.0-p.y));
}
@fragment fn fs(v: Vertex) -> @location(0) vec4f {
  let uv = (v.uv-0.5)*params.xy+0.5;
  if any(uv<vec2f(0)) || any(uv>vec2f(1)) { return vec4f(0); }
  let phase = textureSampleLevel(phaseMap,linearFilter,uv,0);
  let light = textureSampleLevel(lightMap,linearFilter,uv,0);
  let luma = vec3f(0.2126,0.7152,0.0722);
  let t = fract(dot(phase.rgb,luma)-params.z);
  let color = textureSampleLevel(palette,linearFilter,vec2f(t,0.5),0).rgb;
  let brightness = mix(1.0,mix(0.72,1.18,dot(light.rgb,luma)),params.w);
  let a = smoothstep(0.02,0.98,mix(phase.a,light.a,params.w));
  return vec4f(saturate(color*brightness)*a,a);
}
