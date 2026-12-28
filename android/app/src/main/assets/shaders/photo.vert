#include common
#include refract
// a survey photograph laid on the sky where it was taken: north up, east left
uniform mat3 uWorld; uniform mat4 uViewProj; uniform vec3 uCenter; uniform vec3 uEast; uniform float uSize;
out vec2 vP; out vec3 vDir;
void main(){
  vec2 p = vec2(gl_VertexID == 1 || gl_VertexID == 3 ? 1. : -1., gl_VertexID >= 2 ? 1. : -1.);
  vP = p;
  vec3 north = cross(uCenter, uEast);
  vDir = refract2(normalize(uWorld * normalize(uCenter + (uEast * -p.x + north * p.y) * uSize)));
  gl_Position = uViewProj * vec4(vDir, 1.);
}
