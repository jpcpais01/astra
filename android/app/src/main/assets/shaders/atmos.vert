// one screen-filling triangle; the view ray is linear across it
uniform vec3 uRight; uniform vec3 uUp; uniform vec3 uFwd; uniform vec2 uTan;
out vec3 vDir;
void main(){
  vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.);
  vDir = uFwd + uRight * p.x * uTan.x + uUp * p.y * uTan.y;
  gl_Position = vec4(p, 0., 1.);
}
