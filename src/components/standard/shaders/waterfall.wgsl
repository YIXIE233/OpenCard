struct Uniforms { base: vec3f, accent: vec3f, surface: vec3f, progress: f32, rate: f32 }
fn n21(p: vec2f) -> f32 { return fract(sin(p.x*21.281+p.y*93.182)*5821.92); }
fn lineMask(x:f32, len:f32) -> f32 {
  return smoothstep(0.0,0.07,x)*(1.0-smoothstep(len-0.1,len,x));
}
fn shade(at:vec2f) -> vec4f {
  let c = vec2f(at.x,1.0-at.y)*2.0-1.0;
  let offset = abs(c.yx)/vec2f(30.0,5.2);
  let uv = (c+c*offset*offset)*0.5+0.5;
  var grid = uv*max(vec2f(32,5),floor(nsh.size*nsh.scale/vec2f(12,7)));
  let row = floor(grid.y);
  let speed = 2.0+pow(n21(vec2f(0.0,row)),1.35)*10.0;
  grid.x -= floor(nsh.time*uniforms.rate*speed);
  let pos = fract(grid);
  let id = floor(grid);
  let len = mix(0.36,0.94,n21(id+vec2f(13.7,4.1)));
  let rail = smoothstep(0.16,0.38,pos.y)*(1.0-smoothstep(0.62,0.84,pos.y));
  let visible = step(0.4,n21(id))*rail;
  let body = lineMask(pos.x,len)*visible;
  let edge = lineMask(pos.x,min(len,0.16))*visible;
  let depth = 0.18+0.82*n21(vec2f(17.3,row));
  let base = mix(uniforms.base,uniforms.surface,0.25+uv.y*0.16);
  let color = mix(base,uniforms.accent,rail*0.025*depth+body*(0.07+depth*0.27));
  let shaded = mix(color,uniforms.surface,edge*(0.04+depth*0.11));
  let fadeBand = 48.0/max(nsh.size.x,1.0);
  let p = clamp(uniforms.progress,0.0,1.0);
  let x0 = max(p-fadeBand,0.0);
  var mask = 1.0;
  if (p<=0.0) { mask = 0.0; } else { mask = 1.0-smoothstep(x0,max(p,x0+0.0001),at.x); }
  return vec4f(shaded,mask);
}
