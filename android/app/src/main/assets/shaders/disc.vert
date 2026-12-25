// a square facing the camera, centred on the body
uniform vec3 uCenter; uniform vec3 uRight; uniform vec3 uUp; uniform float uSize; uniform mat4 uViewProj;
out vec2 vUv;
void main(){
  vec2 p = vec2(gl_VertexID == 1 || gl_VertexID == 3 ? 1. : -1., gl_VertexID >= 2 ? 1. : -1.);
  vUv = p;
  gl_Position = uViewProj * vec4(uCenter + (uRight * p.x + uUp * p.y) * uSize, 1.);
}
