import { Shader } from 'nsh';
import type { ShaderProps } from 'nsh';

// Canonical WGSL for the NSH <Shader> host. The sibling .wgsl files are
// byte-identical mirrors for host-side (Rust) validation; regenerate them
// from these strings instead of editing either copy by hand.
export const gravityShader = `
struct Uniforms { blobs: array<vec4f,22>, base: vec3f }
fn shade(uv: vec2f) -> vec4f {
  let p = (uv-0.5) * nsh.size / min(nsh.size.x,nsh.size.y);
  var field = 0.16*0.16 / max(dot(p,p),1e-8);
  for(var i=0; i<22; i++) {
    let b = uniforms.blobs[i];
    let q = p - b.xy;
    field += b.z*b.z/max(dot(q,q),1e-8);
  }
  let edge = max(fwidth(field),0.0008);
  return vec4f(uniforms.base,smoothstep(1.0-5.0*nsh.scale*edge,1.0+edge,field));
}
`;
export const waterfallShader = `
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
`;
export const dotNoiseShader = `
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
`;

// Colocation lets nsh check resolve each source statically and compile it
// through Naga. Imported source strings alone are opaque to that check.
type FillProps = Omit<ShaderProps, 'source'>;
export const GravityShader = (props: FillProps) => <Shader {...props} source={gravityShader} />;
export const WaterfallShader = (props: FillProps) => <Shader {...props} source={waterfallShader} />;
export const DotNoiseShader = (props: FillProps) => <Shader {...props} source={dotNoiseShader} />;
