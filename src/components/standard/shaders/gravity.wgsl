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
