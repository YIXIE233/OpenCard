struct Uniforms { base: vec3f, ink: vec3f, rate: f32 }
fn hash21(p:vec2f) -> f32 { return fract(sin(dot(p,vec2f(127.1,311.7)))*43758.5453); }
fn valueNoise(p:vec2f) -> f32 {
  let c = floor(p);
  let f = fract(p);
  let uv = f*f*(3.0-2.0*f);
  let a = mix(hash21(c),hash21(c+vec2f(1,0)),uv.x);
  let b = mix(hash21(c+vec2f(0,1)),hash21(c+vec2f(1,1)),uv.x);
  return mix(a,b,uv.y);
}
fn fbm(start:vec2f) -> f32 {
  var p = start;
  var v = 0.0;
  var amp = 0.56;
  for(var i=0; i<4; i++) {
    v += valueNoise(p)*amp;
    p = p*2.03+vec2f(13.1,7.7);
    amp *= 0.48;
  }
  return v;
}
fn shade(at:vec2f) -> vec4f {
  let uv = vec2f(at.x,1.0-at.y);
  let grid = uv*max(vec2f(12,8),floor(nsh.size*nsh.scale/12.0));
  let local = fract(grid)-0.5;
  let flow = vec2f(uv.x*2.2-nsh.time*uniforms.rate*0.10,uv.y*2.8+sin(nsh.time*uniforms.rate*0.16+uv.x*3.0)*0.16);
  let wave = smoothstep(0.30,0.78,fbm(flow));
  let radius = mix(0.055,0.15,wave);
  let strength = (1.0-smoothstep(radius,radius+0.055,length(local)))*mix(0.24,0.78,wave);
  return vec4f(mix(uniforms.base,uniforms.ink,strength),1.0);
}
